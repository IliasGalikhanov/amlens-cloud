package app_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/memory"
)

// statsNow is 15:00 in Almaty on Monday 7 December 2026.
var statsNow = time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

// store adds a transaction as if it was created at the given time.
func store(t *testing.T, repo *memory.Repository, at time.Time, status domain.Status, amount string, cur domain.Currency, score *int) {
	t.Helper()
	m, err := domain.ParseMoney(amount, cur)
	if err != nil {
		t.Fatal(err)
	}
	tx := domain.Restore(domain.RestoreParams{ID: domain.NewID(), AccountID: domain.NewID(), Kind: domain.KindPurchase,
		Amount: m, MerchantName: "Magnum", Status: status, RiskScore: score, CreatedAt: at, UpdatedAt: at})
	if err := repo.Add(context.Background(), tx, domain.DayOf(at, time.UTC), func(*domain.Transaction, int64) {}); err != nil {
		t.Fatal(err)
	}
}

func score(n int) *int { return &n }

func newStats(t *testing.T) (*app.StatsService, *memory.Repository) {
	t.Helper()
	repo := memory.New()
	return app.NewStatsService(repo, almaty, app.WithStatsClock(func() time.Time { return statsNow })), repo
}

func TestSummaryComparesWithPreviousWindow(t *testing.T) {
	s, repo := newStats(t)
	store(t, repo, statsNow.Add(-time.Hour), domain.StatusApproved, "100", domain.KZT, score(5))
	store(t, repo, statsNow.Add(-2*time.Hour), domain.StatusReview, "2500.50", domain.KZT, score(55))
	store(t, repo, statsNow.Add(-3*time.Hour), domain.StatusDeclined, "10", domain.USD, score(90))
	store(t, repo, statsNow.Add(-30*time.Hour), domain.StatusReview, "7", domain.KZT, score(50)) // previous day, still waiting
	store(t, repo, statsNow.Add(-50*time.Hour), domain.StatusApproved, "1", domain.KZT, nil)     // outside both

	sum, err := s.Summary(context.Background(), app.WindowInput{})
	if err != nil {
		t.Fatal(err)
	}
	if !sum.Window.To.Equal(statsNow) || !sum.Window.From.Equal(statsNow.Add(-24*time.Hour)) {
		t.Fatalf("default window: %+v", sum.Window)
	}
	c := sum.Current
	if c.ByStatus.Total() != 3 || c.ByStatus.Review != 1 || len(c.AtRisk) != 2 ||
		c.AtRisk[0] != (domain.Sum{Minor: 250050, Currency: domain.KZT}) || c.AtRisk[1].Currency != domain.USD {
		t.Fatalf("current: %+v", c)
	}
	if sum.Previous.ByStatus.Total() != 1 || sum.Previous.ByStatus.Review != 1 {
		t.Fatalf("previous: %+v", sum.Previous)
	}
	if sum.Waiting.Count != 2 || !sum.Waiting.Oldest.Equal(statsNow.Add(-30*time.Hour)) {
		t.Fatalf("waiting: %+v", sum.Waiting)
	}
}

func TestStatsWindowValidation(t *testing.T) {
	s, _ := newStats(t)
	ctx := context.Background()
	cases := map[string]app.WindowInput{
		"from": {From: "yesterday"},
		"to":   {From: "2026-01-01T00:00:00Z", To: "2026-12-01T00:00:00Z"}, // 334 days
	}
	for field, in := range cases {
		var ve *domain.ValidationError
		if _, err := s.Summary(ctx, in); !errors.As(err, &ve) || ve.Field != field {
			t.Errorf("%s: %v", field, err)
		}
	}
	// Hourly buckets stop at 7 days; daily ones go up to 92.
	week := app.WindowInput{From: "2026-11-29T00:00:00Z", To: "2026-12-07T00:00:00Z"}
	var ve *domain.ValidationError
	if _, err := s.Activity(ctx, week, "hour"); !errors.As(err, &ve) || ve.Field != "to" {
		t.Errorf("8 days hourly: %v", err)
	}
	if _, err := s.Activity(ctx, week, "day"); err != nil {
		t.Errorf("8 days daily: %v", err)
	}
	if _, err := s.Activity(ctx, app.WindowInput{}, "minute"); !errors.As(err, &ve) || ve.Field != "bucket" {
		t.Errorf("bucket: %v", err)
	}
	if _, err := s.Scores(ctx, app.WindowInput{}, "abc"); !errors.As(err, &ve) || ve.Field != "width" {
		t.Errorf("width: %v", err)
	}
}

func TestActivityFillsBankHours(t *testing.T) {
	s, repo := newStats(t)
	store(t, repo, statsNow.Add(-90*time.Minute), domain.StatusApproved, "1", domain.KZT, score(0)) // 13:30 local
	store(t, repo, statsNow.Add(-80*time.Minute), domain.StatusReview, "1", domain.KZT, score(60))

	a, err := s.Activity(context.Background(), app.WindowInput{}, "")
	if err != nil {
		t.Fatal(err)
	}
	// 24 h ending at 15:00 sharp: 24 full hourly buckets.
	if a.Bucket != domain.BucketHour || len(a.Items) != 24 {
		t.Fatalf("buckets: %s %d", a.Bucket, len(a.Items))
	}
	busy := a.Items[22]
	if !busy.Start.Equal(time.Date(2026, 12, 7, 13, 0, 0, 0, almaty)) || busy.ByStatus.Total() != 2 || busy.ByStatus.Review != 1 {
		t.Fatalf("13:00 bucket: %+v", busy)
	}
}

func TestScoresAndHeatmap(t *testing.T) {
	s, repo := newStats(t)
	store(t, repo, statsNow.Add(-time.Hour), domain.StatusApproved, "1", domain.KZT, score(100))
	store(t, repo, statsNow.Add(-time.Hour), domain.StatusDeclined, "1", domain.KZT, nil)
	ctx := context.Background()

	h, err := s.Scores(ctx, app.WindowInput{}, "20")
	if err != nil || len(h.Bins) != 5 || h.Bins[4].Count != 1 || h.Unscored != 1 {
		t.Fatalf("scores: %v %+v", err, h)
	}
	cells, err := s.Heatmap(ctx, app.WindowInput{})
	if err != nil || len(cells) != 168 {
		t.Fatalf("heatmap: %v %d", err, len(cells))
	}
	// 14:00 on Monday in Almaty.
	if c := cells[14]; c.Weekday != 1 || c.Hour != 14 || c.Count != 2 || c.Flagged != 1 {
		t.Fatalf("Monday 14: %+v", c)
	}
}
