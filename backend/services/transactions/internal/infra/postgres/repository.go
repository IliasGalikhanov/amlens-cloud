// Package postgres implements domain.Repository on PostgreSQL.
package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// Repository stores transactions in the transactions schema.
type Repository struct {
	pool *pgxpool.Pool
}

// NewRepository wraps a pool.
func NewRepository(pool *pgxpool.Pool) *Repository { return &Repository{pool: pool} }

// Pool returns the underlying pool; used by tests.
func (r *Repository) Pool() *pgxpool.Pool { return r.pool }

const columns = `id, account_id, kind, amount_minor, currency, merchant_name,
	counterparty_account_id, description, status, decline_reason, decided_by,
	risk_score, review_reason, idempotency_key, created_at, updated_at`

// Add takes a transaction-scoped advisory lock on the account, so additions
// for one account run one at a time across all replicas while other
// accounts proceed in parallel. The lock is released at COMMIT.
func (r *Repository) Add(ctx context.Context, t *domain.Transaction, day domain.DayRange, decide func(*domain.Transaction, int64)) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "account:"+string(t.AccountID())); err != nil {
			return fmt.Errorf("lock account: %w", err)
		}
		var spent int64
		err := tx.QueryRow(ctx, `SELECT COALESCE(SUM(amount_minor), 0)::bigint FROM transactions.transactions
			WHERE account_id = $1 AND status <> 'declined' AND created_at >= $2 AND created_at < $3`,
			t.AccountID(), day.From, day.To).Scan(&spent)
		if err != nil {
			return fmt.Errorf("sum daily spending: %w", err)
		}
		decide(t, spent)

		_, err = tx.Exec(ctx, `INSERT INTO transactions.transactions (`+columns+`)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
			t.ID(), t.AccountID(), t.Kind(), t.Amount().Minor(), t.Amount().Currency(), t.MerchantName(),
			nullable(string(t.CounterpartyID())), t.Description(), t.Status(), t.DeclineReason(), t.DecidedBy(),
			riskScore(t), t.ReviewReason(), nullable(t.IdempotencyKey()), t.CreatedAt(), t.UpdatedAt())
		if pg.IsUniqueViolation(err, "transactions_idempotency_key") {
			return domain.ErrDuplicateKey
		}
		if err != nil {
			return fmt.Errorf("insert transaction: %w", err)
		}
		return nil
	})
	return err
}

func (r *Repository) Get(ctx context.Context, id domain.ID) (*domain.Transaction, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+columns+` FROM transactions.transactions WHERE id = $1`, id)
	return collectOne(rows)
}

func (r *Repository) GetByIdempotencyKey(ctx context.Context, accountID domain.ID, key string) (*domain.Transaction, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+columns+` FROM transactions.transactions
		WHERE account_id = $1 AND idempotency_key = $2`, accountID, key)
	return collectOne(rows)
}

func (r *Repository) List(ctx context.Context, f domain.ListFilter) ([]*domain.Transaction, error) {
	var (
		where []string
		args  []any
	)
	if f.AccountID != "" {
		args = append(args, f.AccountID)
		where = append(where, fmt.Sprintf("account_id = $%d", len(args)))
	}
	if f.Status != "" {
		args = append(args, f.Status)
		where = append(where, fmt.Sprintf("status = $%d", len(args)))
	}
	q := `SELECT ` + columns + ` FROM transactions.transactions`
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	args = append(args, f.Limit, f.Offset)
	q += fmt.Sprintf(` ORDER BY created_at DESC, id DESC LIMIT $%d OFFSET $%d`, len(args)-1, len(args))

	rows, _ := r.pool.Query(ctx, q, args...)
	txs, err := pgx.CollectRows(rows, scan)
	if err != nil {
		return nil, fmt.Errorf("list transactions: %w", err)
	}
	return txs, nil
}

func (r *Repository) Update(ctx context.Context, id domain.ID, change func(*domain.Transaction) error) (*domain.Transaction, error) {
	var updated *domain.Transaction
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		rows, _ := tx.Query(ctx, `SELECT `+columns+` FROM transactions.transactions WHERE id = $1 FOR UPDATE`, id)
		t, err := collectOne(rows)
		if err != nil {
			return err
		}
		if err := change(t); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE transactions.transactions
			SET status = $2, decline_reason = $3, decided_by = $4, risk_score = $5, review_reason = $6,
			    updated_at = $7 WHERE id = $1`,
			t.ID(), t.Status(), t.DeclineReason(), t.DecidedBy(), riskScore(t), t.ReviewReason(), t.UpdatedAt())
		if err != nil {
			return fmt.Errorf("update transaction: %w", err)
		}
		updated = t
		return nil
	})
	if err != nil {
		return nil, err
	}
	return updated, nil
}

func riskScore(t *domain.Transaction) *int {
	if score, scored := t.RiskScore(); scored {
		return &score
	}
	return nil
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func collectOne(rows pgx.Rows) (*domain.Transaction, error) {
	t, err := pgx.CollectExactlyOneRow(rows, scan)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load transaction: %w", err)
	}
	return t, nil
}

func scan(row pgx.CollectableRow) (*domain.Transaction, error) {
	var (
		id, accountID, kind, currency, merchant, description string
		status, reason, decidedBy, reviewReason              string
		risk                                                 *int
		counterparty                                         pgtype.UUID
		key                                                  pgtype.Text
		amountMinor                                          int64
		createdAt, updatedAt                                 time.Time
	)
	if err := row.Scan(&id, &accountID, &kind, &amountMinor, &currency, &merchant,
		&counterparty, &description, &status, &reason, &decidedBy, &risk, &reviewReason, &key, &createdAt, &updatedAt); err != nil {
		return nil, err
	}
	amount, err := domain.NewMoney(amountMinor, domain.Currency(currency))
	if err != nil {
		return nil, fmt.Errorf("stored amount: %w", err)
	}
	var counterpartyID domain.ID
	if counterparty.Valid {
		counterpartyID = domain.ID(counterparty.String())
	}
	return domain.Restore(domain.RestoreParams{
		ID: domain.ID(id), AccountID: domain.ID(accountID), Kind: domain.Kind(kind), Amount: amount,
		MerchantName: merchant, CounterpartyID: counterpartyID, Description: description,
		Status: domain.Status(status), DeclineReason: reason, DecidedBy: decidedBy,
		RiskScore: risk, ReviewReason: reviewReason,
		IdempotencyKey: key.String, CreatedAt: createdAt, UpdatedAt: updatedAt,
	}), nil
}
