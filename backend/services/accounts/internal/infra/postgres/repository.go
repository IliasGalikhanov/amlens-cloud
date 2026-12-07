// Package postgres implements domain.Repository on PostgreSQL.
package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Repository stores accounts in the accounts schema.
type Repository struct {
	pool *pgxpool.Pool
}

// NewRepository wraps a pool.
func NewRepository(pool *pgxpool.Pool) *Repository { return &Repository{pool: pool} }

// Pool returns the underlying pool; used by tests.
func (r *Repository) Pool() *pgxpool.Pool { return r.pool }

const columns = `id, number, holder_name, holder_iin, currency, status,
	block_reason, daily_limit_minor, created_at, updated_at`

func (r *Repository) Create(ctx context.Context, a *domain.Account) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO accounts.accounts (`+columns+`)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		a.ID(), a.Number(), a.HolderName(), a.HolderIIN(), a.Currency(), a.Status(),
		a.BlockReason(), a.DailyLimit().Minor(), a.CreatedAt(), a.UpdatedAt())
	if pg.IsUniqueViolation(err, "accounts_number_key") {
		return domain.ErrNumberTaken
	}
	if err != nil {
		return fmt.Errorf("insert account: %w", err)
	}
	return nil
}

func (r *Repository) Get(ctx context.Context, id domain.ID) (*domain.Account, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+columns+` FROM accounts.accounts WHERE id = $1`, id)
	return collectOne(rows)
}

func (r *Repository) List(ctx context.Context, f domain.ListFilter) ([]*domain.Account, error) {
	var (
		where []string
		args  []any
	)
	if f.Status != "" {
		args = append(args, f.Status)
		where = append(where, fmt.Sprintf("status = $%d", len(args)))
	}
	if f.HolderIIN != "" {
		args = append(args, f.HolderIIN)
		where = append(where, fmt.Sprintf("holder_iin = $%d", len(args)))
	}
	q := `SELECT ` + columns + ` FROM accounts.accounts`
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	args = append(args, f.Limit, f.Offset)
	q += fmt.Sprintf(` ORDER BY created_at DESC, id DESC LIMIT $%d OFFSET $%d`, len(args)-1, len(args))

	rows, _ := r.pool.Query(ctx, q, args...)
	accounts, err := pgx.CollectRows(rows, scanAccount)
	if err != nil {
		return nil, fmt.Errorf("list accounts: %w", err)
	}
	return accounts, nil
}

// Update locks the row with SELECT ... FOR UPDATE, so two replicas changing
// the same account run one after the other instead of overwriting each other.
func (r *Repository) Update(ctx context.Context, id domain.ID, change func(*domain.Account) error) (*domain.Account, error) {
	var updated *domain.Account
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		rows, _ := tx.Query(ctx, `SELECT `+columns+` FROM accounts.accounts WHERE id = $1 FOR UPDATE`, id)
		a, err := collectOne(rows)
		if err != nil {
			return err
		}
		if err := change(a); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE accounts.accounts
			SET status = $2, block_reason = $3, daily_limit_minor = $4, updated_at = $5
			WHERE id = $1`,
			a.ID(), a.Status(), a.BlockReason(), a.DailyLimit().Minor(), a.UpdatedAt())
		if err != nil {
			return fmt.Errorf("update account: %w", err)
		}
		updated = a
		return nil
	})
	if err != nil {
		return nil, err
	}
	return updated, nil
}

func collectOne(rows pgx.Rows) (*domain.Account, error) {
	a, err := pgx.CollectExactlyOneRow(rows, scanAccount)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load account: %w", err)
	}
	return a, nil
}

func scanAccount(row pgx.CollectableRow) (*domain.Account, error) {
	var (
		id, number, name, iin, currency, status, reason string
		limitMinor                                      int64
		createdAt, updatedAt                            time.Time
	)
	if err := row.Scan(&id, &number, &name, &iin, &currency, &status,
		&reason, &limitMinor, &createdAt, &updatedAt); err != nil {
		return nil, err
	}
	limit, err := domain.NewMoney(limitMinor, domain.Currency(currency))
	if err != nil {
		return nil, fmt.Errorf("stored daily limit: %w", err)
	}
	return domain.Restore(domain.RestoreParams{
		ID:          domain.ID(id),
		Number:      domain.Number(number),
		HolderName:  name,
		HolderIIN:   domain.IIN(iin),
		Status:      domain.Status(status),
		BlockReason: reason,
		DailyLimit:  limit,
		CreatedAt:   createdAt,
		UpdatedAt:   updatedAt,
	}), nil
}
