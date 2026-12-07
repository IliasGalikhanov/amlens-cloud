package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Users implements domain.UserRepository.
type Users struct {
	pool *pgxpool.Pool
}

// NewUsers wraps a pool.
func NewUsers(pool *pgxpool.Pool) *Users { return &Users{pool: pool} }

const userColumns = `id, email, password_hash, role, created_at`

func (r *Users) Create(ctx context.Context, u *domain.User) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO accounts.users (`+userColumns+`) VALUES ($1, $2, $3, $4, $5)`,
		u.ID(), u.Email(), u.PasswordHash(), u.Role(), u.CreatedAt())
	if pg.IsUniqueViolation(err, "users_email_key") {
		return domain.ErrEmailTaken
	}
	if err != nil {
		return fmt.Errorf("insert user: %w", err)
	}
	return nil
}

func (r *Users) GetByEmail(ctx context.Context, email string) (*domain.User, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+userColumns+` FROM accounts.users WHERE email = $1`, email)
	return collectUser(rows)
}

func (r *Users) GetByID(ctx context.Context, id domain.ID) (*domain.User, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+userColumns+` FROM accounts.users WHERE id = $1`, id)
	return collectUser(rows)
}

func collectUser(rows pgx.Rows) (*domain.User, error) {
	u, err := pgx.CollectExactlyOneRow(rows, func(row pgx.CollectableRow) (*domain.User, error) {
		var (
			id, email, hash, role string
			createdAt             time.Time
		)
		if err := row.Scan(&id, &email, &hash, &role, &createdAt); err != nil {
			return nil, err
		}
		return domain.RestoreUser(domain.ID(id), email, hash, domain.UserRole(role), createdAt), nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrUserNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load user: %w", err)
	}
	return u, nil
}
