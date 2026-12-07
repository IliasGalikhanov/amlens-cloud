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

const evalColumns = `transaction_id, account_id, amount_minor, currency, occurred_at, score, decision, hits, created_at`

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
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (transaction_id) DO NOTHING`,
		ev.TransactionID, ev.AccountID, ev.Amount.Minor(), ev.Amount.Currency(), ev.OccurredAt,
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
		txID, accountID, currency, decision string
		amountMinor                         int64
		score                               int
		hitsJSON                            []byte
		occurredAt, createdAt               time.Time
	)
	if err := row.Scan(&txID, &accountID, &amountMinor, &currency, &occurredAt, &score, &decision, &hitsJSON, &createdAt); err != nil {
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
	return domain.Evaluation{
		TransactionID: txID, AccountID: accountID, Amount: amount, OccurredAt: occurredAt.UTC(),
		Score: score, Decision: domain.Decision(decision), Hits: hits, CreatedAt: createdAt.UTC(),
	}, nil
}
