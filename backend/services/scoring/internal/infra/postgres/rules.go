// Package postgres implements the scoring repositories on PostgreSQL.
package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// Rules implements domain.RuleRepository.
type Rules struct{ pool *pgxpool.Pool }

// NewRules wraps a pool.
func NewRules(pool *pgxpool.Pool) *Rules { return &Rules{pool: pool} }

const ruleColumns = `id, name, kind, params, score, enabled, created_at, updated_at`

func (r *Rules) Create(ctx context.Context, rule *domain.Rule) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO scoring.rules (`+ruleColumns+`) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
		rule.ID(), rule.Name(), rule.Kind(), []byte(rule.Condition().Params()), rule.Score(), rule.Enabled(),
		rule.CreatedAt(), rule.UpdatedAt())
	return mapRuleErr(err, "insert rule")
}

func (r *Rules) Get(ctx context.Context, id domain.ID) (*domain.Rule, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+ruleColumns+` FROM scoring.rules WHERE id = $1`, id)
	rule, err := pgx.CollectExactlyOneRow(rows, scanRule)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrRuleNotFound
	}
	return rule, err
}

func (r *Rules) List(ctx context.Context) ([]*domain.Rule, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+ruleColumns+` FROM scoring.rules ORDER BY name`)
	rules, err := pgx.CollectRows(rows, scanRule)
	if err != nil {
		return nil, fmt.Errorf("list rules: %w", err)
	}
	return rules, nil
}

func (r *Rules) Update(ctx context.Context, id domain.ID, change func(*domain.Rule) error) (*domain.Rule, error) {
	var updated *domain.Rule
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		rows, _ := tx.Query(ctx, `SELECT `+ruleColumns+` FROM scoring.rules WHERE id = $1 FOR UPDATE`, id)
		rule, err := pgx.CollectExactlyOneRow(rows, scanRule)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrRuleNotFound
		}
		if err != nil {
			return err
		}
		if err := change(rule); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE scoring.rules SET name = $2, kind = $3, params = $4, score = $5,
			enabled = $6, updated_at = $7 WHERE id = $1`,
			rule.ID(), rule.Name(), rule.Kind(), []byte(rule.Condition().Params()), rule.Score(), rule.Enabled(), rule.UpdatedAt())
		if err != nil {
			return mapRuleErr(err, "update rule")
		}
		updated = rule
		return nil
	})
	if err != nil {
		return nil, err
	}
	return updated, nil
}

func mapRuleErr(err error, what string) error {
	switch {
	case err == nil:
		return nil
	case pg.IsUniqueViolation(err, "rules_name_key"):
		return domain.ErrRuleNameTaken
	}
	return fmt.Errorf("%s: %w", what, err)
}

func scanRule(row pgx.CollectableRow) (*domain.Rule, error) {
	var (
		id, name, kind       string
		params               []byte
		score                int
		enabled              bool
		createdAt, updatedAt time.Time
	)
	if err := row.Scan(&id, &name, &kind, &params, &score, &enabled, &createdAt, &updatedAt); err != nil {
		return nil, err
	}
	return domain.RestoreRule(domain.ID(id), name, domain.Kind(kind), params, score, enabled, createdAt, updatedAt)
}
