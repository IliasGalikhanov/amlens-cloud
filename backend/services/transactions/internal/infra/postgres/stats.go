package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// Statistics are one GROUP BY query each over transactions_created_idx (or
// transactions_status_created_idx for the review queue); gaps are filled in
// the domain, not in SQL.

// Totals implements domain.StatsReader.
func (r *Repository) Totals(ctx context.Context, w domain.Window) (domain.WindowTotals, error) {
	var b domain.TotalsBuilder
	rows, _ := r.pool.Query(ctx, `
		SELECT status, currency, count(*)::int, sum(amount_minor)::bigint
		FROM transactions.transactions
		WHERE created_at >= $1 AND created_at < $2
		GROUP BY 1, 2`, w.From, w.To)
	defer rows.Close()
	for rows.Next() {
		var (
			status, currency string
			n                int
			minor            int64
		)
		if err := rows.Scan(&status, &currency, &n, &minor); err != nil {
			return domain.WindowTotals{}, fmt.Errorf("scan totals: %w", err)
		}
		b.Add(domain.Status(status), domain.Currency(currency), n, minor)
	}
	if err := rows.Err(); err != nil {
		return domain.WindowTotals{}, fmt.Errorf("totals: %w", err)
	}
	return b.Totals(), nil
}

// Waiting implements domain.StatsReader.
func (r *Repository) Waiting(ctx context.Context) (domain.Waiting, error) {
	var w domain.Waiting
	err := r.pool.QueryRow(ctx, `SELECT count(*)::int, min(created_at)
		FROM transactions.transactions WHERE status = 'review'`).Scan(&w.Count, &w.Oldest)
	if err != nil {
		return domain.Waiting{}, fmt.Errorf("review queue: %w", err)
	}
	if w.Oldest != nil {
		utc := w.Oldest.UTC()
		w.Oldest = &utc
	}
	return w, nil
}

// Activity implements domain.StatsReader. date_trunc on the local wall
// clock gives the bucket start as a timestamp without zone; it is turned
// back into an instant in loc.
func (r *Repository) Activity(ctx context.Context, w domain.Window, b domain.Bucket, loc *time.Location) ([]domain.ActivityBucket, error) {
	rows, _ := r.pool.Query(ctx, `
		SELECT date_trunc($3, created_at AT TIME ZONE $4) AS start_local, status, count(*)::int
		FROM transactions.transactions
		WHERE created_at >= $1 AND created_at < $2
		GROUP BY 1, 2`, w.From, w.To, string(b), loc.String())
	defer rows.Close()
	byStart := map[time.Time]*domain.StatusCounts{}
	var order []time.Time
	for rows.Next() {
		var (
			wall   time.Time
			status string
			n      int
		)
		if err := rows.Scan(&wall, &status, &n); err != nil {
			return nil, fmt.Errorf("scan activity: %w", err)
		}
		start := time.Date(wall.Year(), wall.Month(), wall.Day(), wall.Hour(), 0, 0, 0, loc)
		c, ok := byStart[start]
		if !ok {
			c = &domain.StatusCounts{}
			byStart[start] = c
			order = append(order, start)
		}
		c.Add(domain.Status(status), n)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("activity: %w", err)
	}
	out := make([]domain.ActivityBucket, 0, len(order))
	for _, start := range order {
		out = append(out, domain.ActivityBucket{Start: start, ByStatus: *byStart[start]})
	}
	return out, nil
}

// ScoreCounts implements domain.StatsReader; NULL scores are the unscored.
func (r *Repository) ScoreCounts(ctx context.Context, w domain.Window) (map[int]int, int, error) {
	rows, _ := r.pool.Query(ctx, `
		SELECT risk_score, count(*)::int
		FROM transactions.transactions
		WHERE created_at >= $1 AND created_at < $2
		GROUP BY 1`, w.From, w.To)
	defer rows.Close()
	perScore, unscored := map[int]int{}, 0
	for rows.Next() {
		var (
			score *int
			n     int
		)
		if err := rows.Scan(&score, &n); err != nil {
			return nil, 0, fmt.Errorf("scan scores: %w", err)
		}
		if score == nil {
			unscored += n
		} else {
			perScore[*score] += n
		}
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("scores: %w", err)
	}
	return perScore, unscored, nil
}

// Heatmap implements domain.StatsReader.
func (r *Repository) Heatmap(ctx context.Context, w domain.Window, loc *time.Location) ([]domain.HeatCell, error) {
	rows, _ := r.pool.Query(ctx, `
		SELECT extract(isodow FROM created_at AT TIME ZONE $3)::int,
		       extract(hour   FROM created_at AT TIME ZONE $3)::int,
		       count(*)::int,
		       (count(*) FILTER (WHERE status IN ('review', 'declined')))::int
		FROM transactions.transactions
		WHERE created_at >= $1 AND created_at < $2
		GROUP BY 1, 2`, w.From, w.To, loc.String())
	cells, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.HeatCell, error) {
		var c domain.HeatCell
		err := row.Scan(&c.Weekday, &c.Hour, &c.Count, &c.Flagged)
		return c, err
	})
	if err != nil {
		return nil, fmt.Errorf("heatmap: %w", err)
	}
	return cells, nil
}
