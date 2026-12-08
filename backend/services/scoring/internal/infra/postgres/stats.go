package postgres

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// CountHits unnests the stored hits of the window's evaluations; the
// window is served by evaluations_occurred_idx.
func (e *Evaluations) CountHits(ctx context.Context, w domain.Window) (int, map[domain.ID]domain.RuleHits, error) {
	var n int
	if err := e.pool.QueryRow(ctx, `SELECT count(*)::int FROM scoring.evaluations
		WHERE occurred_at >= $1 AND occurred_at < $2`, w.From, w.To).Scan(&n); err != nil {
		return 0, nil, fmt.Errorf("count evaluations: %w", err)
	}
	rows, _ := e.pool.Query(ctx, `
		SELECT hit->>'rule_id', count(*)::int, COALESCE(sum((hit->>'score')::int), 0)::int,
		       (count(*) FILTER (WHERE e.decision = 'approve'))::int,
		       (count(*) FILTER (WHERE e.decision = 'review'))::int,
		       (count(*) FILTER (WHERE e.decision = 'decline'))::int
		FROM scoring.evaluations e CROSS JOIN LATERAL jsonb_array_elements(e.hits) AS hit
		WHERE e.occurred_at >= $1 AND e.occurred_at < $2
		GROUP BY 1`, w.From, w.To)
	defer rows.Close()
	hits := map[domain.ID]domain.RuleHits{}
	for rows.Next() {
		var (
			id string
			h  domain.RuleHits
		)
		if err := rows.Scan(&id, &h.Hits, &h.Points, &h.ByDecision.Approve, &h.ByDecision.Review, &h.ByDecision.Decline); err != nil {
			return 0, nil, fmt.Errorf("scan rule hits: %w", err)
		}
		hits[domain.ID(id)] = h
	}
	if err := rows.Err(); err != nil {
		return 0, nil, fmt.Errorf("rule hits: %w", err)
	}
	return n, hits, nil
}

// InWindow loads a window of evaluations for a replay, through
// evaluations_occurred_idx.
func (e *Evaluations) InWindow(ctx context.Context, w domain.Window, limit int) ([]domain.Evaluation, error) {
	rows, _ := e.pool.Query(ctx, `SELECT `+evalColumns+` FROM scoring.evaluations
		WHERE occurred_at >= $1 AND occurred_at < $2
		ORDER BY occurred_at, transaction_id
		LIMIT $3`, w.From, w.To, limit)
	evs, err := pgx.CollectRows(rows, scanEvaluation)
	if err != nil {
		return nil, fmt.Errorf("load evaluations: %w", err)
	}
	return evs, nil
}
