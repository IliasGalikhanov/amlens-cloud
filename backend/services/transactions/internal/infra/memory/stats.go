package memory

import (
	"context"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// The statistics below follow the PostgreSQL queries row by row, so the
// application and HTTP tests see the same numbers.

func (r *Repository) inWindow(w domain.Window) []domain.Transaction {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []domain.Transaction
	for _, t := range r.txs {
		if w.Contains(t.CreatedAt()) {
			out = append(out, t)
		}
	}
	return out
}

func (r *Repository) Totals(_ context.Context, w domain.Window) (domain.WindowTotals, error) {
	var b domain.TotalsBuilder
	for _, t := range r.inWindow(w) {
		b.Add(t.Status(), t.Amount().Currency(), 1, t.Amount().Minor())
	}
	return b.Totals(), nil
}

func (r *Repository) Waiting(context.Context) (domain.Waiting, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var w domain.Waiting
	for _, t := range r.txs {
		if t.Status() != domain.StatusReview {
			continue
		}
		w.Count++
		if at := t.CreatedAt().UTC(); w.Oldest == nil || at.Before(*w.Oldest) {
			w.Oldest = &at
		}
	}
	return w, nil
}

func (r *Repository) Activity(_ context.Context, w domain.Window, b domain.Bucket, loc *time.Location) ([]domain.ActivityBucket, error) {
	byStart := map[int64]*domain.ActivityBucket{}
	for _, t := range r.inWindow(w) {
		start := b.Start(t.CreatedAt(), loc)
		a, ok := byStart[start.Unix()]
		if !ok {
			a = &domain.ActivityBucket{Start: start}
			byStart[start.Unix()] = a
		}
		a.ByStatus.Add(t.Status(), 1)
	}
	out := make([]domain.ActivityBucket, 0, len(byStart))
	for _, a := range byStart {
		out = append(out, *a)
	}
	return out, nil
}

func (r *Repository) ScoreCounts(_ context.Context, w domain.Window) (map[int]int, int, error) {
	perScore, unscored := map[int]int{}, 0
	for _, t := range r.inWindow(w) {
		if score, ok := t.RiskScore(); ok {
			perScore[score]++
		} else {
			unscored++
		}
	}
	return perScore, unscored, nil
}

func (r *Repository) Heatmap(_ context.Context, w domain.Window, loc *time.Location) ([]domain.HeatCell, error) {
	var cells []domain.HeatCell
	for _, t := range r.inWindow(w) {
		l := t.CreatedAt().In(loc)
		c := domain.HeatCell{Weekday: domain.ISOWeekday(l), Hour: l.Hour(), Count: 1}
		if domain.IsFlagged(t.Status()) {
			c.Flagged = 1
		}
		cells = append(cells, c)
	}
	return cells, nil
}
