// Package postgres implements domain.Repository on PostgreSQL.
package postgres

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

// Repository stores the bank schema.
//
// Customer rows are locked FOR NO KEY UPDATE, which does not clash with the
// foreign-key locks taken by inserting payments, and always in id order, so
// opposite transfers cannot deadlock.
type Repository struct{ pool *pgxpool.Pool }

// NewRepository wraps a pool.
func NewRepository(pool *pgxpool.Pool) *Repository { return &Repository{pool: pool} }

type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

const customerColumns = `id, phone, full_name, pin_hash, failed_attempts, locked_until,
	account_id, account_number, balance_minor, held_minor, created_at`

func (r *Repository) CreateCustomer(ctx context.Context, c *domain.Customer) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO bank.customers (`+customerColumns+`)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
		c.ID, c.Phone, c.FullName, c.PINHash, c.FailedAttempts, nullTime(c.LockedUntil),
		c.AccountID, c.AccountNumber, c.Balance, c.Held, c.CreatedAt)
	if pg.IsUniqueViolation(err, "customers_phone_key") {
		return domain.ErrPhoneTaken
	}
	if err != nil {
		return fmt.Errorf("insert customer: %w", err)
	}
	return nil
}

func (r *Repository) GetCustomer(ctx context.Context, id domain.ID) (*domain.Customer, error) {
	return getCustomer(ctx, r.pool, `id = $1`, id)
}

func (r *Repository) GetCustomerByPhone(ctx context.Context, phone domain.Phone) (*domain.Customer, error) {
	return getCustomer(ctx, r.pool, `phone = $1`, phone)
}

func (r *Repository) UpdateLogin(ctx context.Context, id domain.ID, change func(*domain.Customer) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		c, err := lockCustomer(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := change(c); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE bank.customers SET failed_attempts = $2, locked_until = $3 WHERE id = $1`,
			c.ID, c.FailedAttempts, nullTime(c.LockedUntil))
		return err
	})
}

const paymentColumns = `id, kind, from_customer_id, from_account_id, from_name,
	to_customer_id, to_account_id, to_name, merchant_name, amount_minor, description,
	status, reject_code, antifraud_id, idempotency_key, created_at, updated_at`

func (r *Repository) StartPayment(ctx context.Context, p *domain.Payment) (*domain.Payment, bool, error) {
	stored, replayed := p, false
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		// The lock also serialises repeats of the same idempotency key.
		payer, err := lockCustomer(ctx, tx, p.From.CustomerID)
		if err != nil {
			return err
		}
		existing, err := getPayment(ctx, tx, `from_customer_id = $1 AND idempotency_key = $2`,
			p.From.CustomerID, p.IdempotencyKey)
		if err == nil {
			if !existing.SameRequest(p) {
				return domain.ErrIdempotencyConflict
			}
			stored, replayed = existing, true
			return nil
		}
		if !errors.Is(err, domain.ErrPaymentNotFound) {
			return err
		}
		if err := payer.Hold(p.Amount); err != nil {
			return err
		}
		if err := saveMoney(ctx, tx, payer); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO bank.payments (`+paymentColumns+`)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
			p.ID, p.Kind, p.From.CustomerID, p.From.AccountID, p.From.Name,
			nullString(string(p.To.CustomerID)), nullString(p.To.AccountID), p.To.Name, p.MerchantName,
			p.Amount, p.Description, p.Status, p.RejectCode, nullString(p.AntifraudID),
			p.IdempotencyKey, p.CreatedAt, p.UpdatedAt)
		if err != nil {
			return fmt.Errorf("insert payment: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	return stored, replayed, nil
}

func (r *Repository) ApplyVerdict(ctx context.Context, id domain.ID, v domain.Verdict, now time.Time) (*domain.Payment, error) {
	var p *domain.Payment
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		var err error
		if p, err = getPayment(ctx, tx, `id = $1 FOR UPDATE`, id); err != nil {
			return err
		}
		if p.Status.IsFinal() {
			return nil
		}
		ids := []domain.ID{p.From.CustomerID}
		if p.Kind == domain.KindTransfer {
			ids = append(ids, p.To.CustomerID)
		}
		slices.Sort(ids)
		locked := map[domain.ID]*domain.Customer{}
		for _, cid := range ids {
			if locked[cid], err = lockCustomer(ctx, tx, cid); err != nil {
				return err
			}
		}
		// locked[""] is nil for a purchase, which has no receiver.
		if err := p.Apply(v, locked[p.From.CustomerID], locked[p.To.CustomerID], now); err != nil {
			return err
		}
		for _, cid := range ids {
			if err := saveMoney(ctx, tx, locked[cid]); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `UPDATE bank.payments
			SET status = $2, reject_code = $3, antifraud_id = $4, updated_at = $5 WHERE id = $1`,
			p.ID, p.Status, p.RejectCode, nullString(p.AntifraudID), p.UpdatedAt)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("apply verdict: %w", err)
	}
	return p, nil
}

func (r *Repository) GetPayment(ctx context.Context, id domain.ID) (*domain.Payment, error) {
	return getPayment(ctx, r.pool, `id = $1`, id)
}

func (r *Repository) ListPayments(ctx context.Context, customer domain.ID, limit, offset int) ([]*domain.Payment, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+paymentColumns+` FROM bank.payments
		WHERE from_customer_id = $1 OR (to_customer_id = $1 AND status = 'completed')
		ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`, customer, limit, offset)
	return collectPayments(rows)
}

func (r *Repository) TakeUnsettled(ctx context.Context, stuckBefore, now time.Time, limit int) ([]*domain.Payment, error) {
	rows, _ := r.pool.Query(ctx, `UPDATE bank.payments SET checked_at = $2
		WHERE id IN (
			SELECT id FROM bank.payments
			WHERE status = 'review' OR (status = 'processing' AND created_at < $1)
			ORDER BY checked_at NULLS FIRST LIMIT $3
			FOR UPDATE SKIP LOCKED)
		RETURNING `+paymentColumns, stuckBefore, now, limit)
	return collectPayments(rows)
}

func getCustomer(ctx context.Context, q querier, where string, args ...any) (*domain.Customer, error) {
	rows, _ := q.Query(ctx, `SELECT `+customerColumns+` FROM bank.customers WHERE `+where, args...)
	c, err := pgx.CollectExactlyOneRow(rows, func(row pgx.CollectableRow) (*domain.Customer, error) {
		var (
			c      domain.Customer
			locked *time.Time
		)
		err := row.Scan(&c.ID, &c.Phone, &c.FullName, &c.PINHash, &c.FailedAttempts, &locked,
			&c.AccountID, &c.AccountNumber, &c.Balance, &c.Held, &c.CreatedAt)
		if locked != nil {
			c.LockedUntil = locked.UTC()
		}
		c.CreatedAt = c.CreatedAt.UTC()
		return &c, err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrCustomerNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load customer: %w", err)
	}
	return c, nil
}

func lockCustomer(ctx context.Context, tx pgx.Tx, id domain.ID) (*domain.Customer, error) {
	return getCustomer(ctx, tx, `id = $1 FOR NO KEY UPDATE`, id)
}

func saveMoney(ctx context.Context, tx pgx.Tx, c *domain.Customer) error {
	_, err := tx.Exec(ctx, `UPDATE bank.customers SET balance_minor = $2, held_minor = $3 WHERE id = $1`,
		c.ID, c.Balance, c.Held)
	if err != nil {
		return fmt.Errorf("save balance: %w", err)
	}
	return nil
}

func getPayment(ctx context.Context, q querier, where string, args ...any) (*domain.Payment, error) {
	rows, _ := q.Query(ctx, `SELECT `+paymentColumns+` FROM bank.payments WHERE `+where, args...)
	p, err := pgx.CollectExactlyOneRow(rows, scanPayment)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrPaymentNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load payment: %w", err)
	}
	return p, nil
}

func collectPayments(rows pgx.Rows) ([]*domain.Payment, error) {
	payments, err := pgx.CollectRows(rows, scanPayment)
	if err != nil {
		return nil, fmt.Errorf("list payments: %w", err)
	}
	return payments, nil
}

func scanPayment(row pgx.CollectableRow) (*domain.Payment, error) {
	var (
		p                              domain.Payment
		toCustomer, toAccount, fraudID *string
	)
	err := row.Scan(&p.ID, &p.Kind, &p.From.CustomerID, &p.From.AccountID, &p.From.Name,
		&toCustomer, &toAccount, &p.To.Name, &p.MerchantName, &p.Amount, &p.Description,
		&p.Status, &p.RejectCode, &fraudID, &p.IdempotencyKey, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		return nil, err
	}
	p.To.CustomerID = domain.ID(value(toCustomer))
	p.To.AccountID = value(toAccount)
	p.AntifraudID = value(fraudID)
	p.CreatedAt, p.UpdatedAt = p.CreatedAt.UTC(), p.UpdatedAt.UTC()
	return &p, nil
}

func value(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func nullString(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func nullTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}
