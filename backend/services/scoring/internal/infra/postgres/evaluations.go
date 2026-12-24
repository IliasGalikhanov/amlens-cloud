package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// Evaluations implements domain.EvaluationRepository.
type Evaluations struct{ pool *pgxpool.Pool }

// NewEvaluations wraps a pool.
func NewEvaluations(pool *pgxpool.Pool) *Evaluations { return &Evaluations{pool: pool} }

// Pool returns the underlying pool; used by tests.
func (e *Evaluations) Pool() *pgxpool.Pool { return e.pool }

const evalColumns = `transaction_id, account_id, kind, counterparty_account_id, merchant_name, amount_minor, currency,
	occurred_at, score, decision, hits, created_at`

type hitJSON struct {
	RuleID   string `json:"rule_id"`
	RuleName string `json:"rule_name"`
	Kind     string `json:"kind"`
	Score    int    `json:"score"`
	Detail   string `json:"detail"`
}

// Save inserts the evaluation; if another call stored one for the same
// transaction first, that one wins and is returned.
func (e *Evaluations) Save(ctx context.Context, ev domain.Evaluation) (domain.Evaluation, error) {
	hits := make([]hitJSON, 0, len(ev.Hits))
	for _, h := range ev.Hits {
		hits = append(hits, hitJSON{RuleID: string(h.RuleID), RuleName: h.RuleName, Kind: string(h.Kind), Score: h.Score, Detail: h.Detail})
	}
	hitsJSON, err := json.Marshal(hits)
	if err != nil {
		return domain.Evaluation{}, err
	}
	tag, err := e.pool.Exec(ctx, `INSERT INTO scoring.evaluations (`+evalColumns+`)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (transaction_id) DO NOTHING`,
		ev.TransactionID, ev.AccountID, ev.Kind, nullable(ev.CounterpartyID), ev.MerchantName, ev.Amount.Minor(), ev.Amount.Currency(), ev.OccurredAt,
		ev.Score, ev.Decision, hitsJSON, ev.CreatedAt)
	if err != nil {
		return domain.Evaluation{}, fmt.Errorf("insert evaluation: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return e.Get(ctx, ev.TransactionID)
	}
	return ev, nil
}

func (e *Evaluations) Get(ctx context.Context, transactionID string) (domain.Evaluation, error) {
	rows, _ := e.pool.Query(ctx, `SELECT `+evalColumns+` FROM scoring.evaluations WHERE transaction_id = $1`, transactionID)
	ev, err := pgx.CollectExactlyOneRow(rows, scanEvaluation)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Evaluation{}, domain.ErrEvaluationNotFound
	}
	if err != nil {
		return domain.Evaluation{}, fmt.Errorf("load evaluation: %w", err)
	}
	return ev, nil
}

func (e *Evaluations) CountRecent(ctx context.Context, accountID string, since, until time.Time, exclude string) (int, error) {
	var n int
	err := e.pool.QueryRow(ctx, `SELECT count(*) FROM scoring.evaluations
		WHERE account_id = $1 AND occurred_at >= $2 AND occurred_at < $3 AND transaction_id <> $4`,
		accountID, since, until, exclude).Scan(&n)
	if err != nil {
		return 0, fmt.Errorf("count recent evaluations: %w", err)
	}
	return n, nil
}

func scanEvaluation(row pgx.CollectableRow) (domain.Evaluation, error) {
	var (
		txID, accountID, kind, merchant, currency, decision string
		counterparty                                        *string
		amountMinor                                         int64
		score                                               int
		hitsJSON                                            []byte
		occurredAt, createdAt                               time.Time
	)
	if err := row.Scan(&txID, &accountID, &kind, &counterparty, &merchant, &amountMinor, &currency, &occurredAt, &score, &decision, &hitsJSON, &createdAt); err != nil {
		return domain.Evaluation{}, err
	}
	amount, err := domain.NewMoney(amountMinor, domain.Currency(currency))
	if err != nil {
		return domain.Evaluation{}, err
	}
	var stored []hitJSON
	if err := json.Unmarshal(hitsJSON, &stored); err != nil {
		return domain.Evaluation{}, fmt.Errorf("stored hits: %w", err)
	}
	hits := make([]domain.Hit, 0, len(stored))
	for _, h := range stored {
		hits = append(hits, domain.Hit{RuleID: domain.ID(h.RuleID), RuleName: h.RuleName, Kind: domain.Kind(h.Kind), Score: h.Score, Detail: h.Detail})
	}
	ev := domain.Evaluation{
		TransactionID: txID, AccountID: accountID, Kind: kind, MerchantName: merchant, Amount: amount, OccurredAt: occurredAt.UTC(),
		Score: score, Decision: domain.Decision(decision), Hits: hits, CreatedAt: createdAt.UTC(),
	}
	if counterparty != nil {
		ev.CounterpartyID = *counterparty
	}
	return ev, nil
}

// History reads the account's last 30 days in one indexed query.
func (e *Evaluations) History(ctx context.Context, accountID, counterpartyID string, before time.Time, exclude string) (domain.AccountHistory, error) {
	var h domain.AccountHistory
	err := e.pool.QueryRow(ctx, `SELECT count(*),
			coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY amount_minor), 0),
			count(*) FILTER (WHERE occurred_at >= $4),
			count(*) FILTER (WHERE occurred_at >= $5),
			coalesce(bool_or(kind = 'transfer' AND counterparty_account_id = NULLIF($6, '')::uuid), false)
		FROM scoring.evaluations
		WHERE account_id = $1 AND occurred_at >= $3 AND occurred_at < $2 AND transaction_id <> $7`,
		accountID, before, before.Add(-domain.ModelUsualWindow), before.Add(-domain.ModelDayWindow),
		before.Add(-domain.ModelBurstWindow), counterpartyID, exclude).
		Scan(&h.Count30d, &h.MedianMinor, &h.Count24h, &h.Count10m, &h.KnownRecipient)
	if err != nil {
		return domain.AccountHistory{}, fmt.Errorf("load account history: %w", err)
	}
	return h, nil
}

// TransferNeighbourhood expands from the seeds one hop at a time along
// transfers in either direction, then loads the edges among the accounts it
// reached. Each step is one indexed query; growth stops at limit accounts.
func (e *Evaluations) TransferNeighbourhood(ctx context.Context, seeds []string, hops int, since, until time.Time, limit int) ([]domain.Transfer, error) {
	reached := map[string]bool{}
	frontier := []string{}
	for _, s := range seeds {
		if !reached[s] {
			reached[s] = true
			frontier = append(frontier, s)
		}
	}
	for step := 0; step < hops && len(frontier) > 0 && len(reached) < limit; step++ {
		rows, _ := e.pool.Query(ctx, `
			SELECT DISTINCT CASE WHEN account_id = ANY($1::uuid[]) THEN counterparty_account_id ELSE account_id END::text
			FROM scoring.evaluations
			WHERE kind = 'transfer' AND counterparty_account_id IS NOT NULL
			  AND occurred_at >= $2 AND occurred_at < $3
			  AND (account_id = ANY($1::uuid[]) OR counterparty_account_id = ANY($1::uuid[]))
			LIMIT $4`, frontier, since, until, limit)
		neighbours, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return nil, fmt.Errorf("expand transfer graph: %w", err)
		}
		frontier = frontier[:0]
		for _, n := range neighbours {
			if !reached[n] && len(reached) < limit {
				reached[n] = true
				frontier = append(frontier, n)
			}
		}
	}

	nodes := make([]string, 0, len(reached))
	for n := range reached {
		nodes = append(nodes, n)
	}
	rows, _ := e.pool.Query(ctx, `
		SELECT account_id::text, counterparty_account_id::text, count(*)::int
		FROM scoring.evaluations
		WHERE kind = 'transfer' AND occurred_at >= $2 AND occurred_at < $3
		  AND account_id = ANY($1::uuid[]) AND counterparty_account_id = ANY($1::uuid[])
		GROUP BY 1, 2
		ORDER BY 3 DESC, 1, 2
		LIMIT $4`, nodes, since, until, limit)
	edges, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.Transfer, error) {
		var t domain.Transfer
		err := row.Scan(&t.From, &t.To, &t.Count)
		return t, err
	})
	if err != nil {
		return nil, fmt.Errorf("load transfer graph: %w", err)
	}
	return edges, nil
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
