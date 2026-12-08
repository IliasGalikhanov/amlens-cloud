package postgres_test

import (
	"context"
	"testing"
	"time"
	_ "time/tzdata" // Asia/Almaty on machines without a zone database

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/postgres"
)

func addAt(t *testing.T, repo *postgres.Repository, at time.Time, status domain.Status, amount string, cur domain.Currency, score *int) {
	t.Helper()
	m, _ := domain.ParseMoney(amount, cur)
	tx := domain.Restore(domain.RestoreParams{ID: domain.NewID(), AccountID: domain.NewID(), Kind: domain.KindPurchase,
		Amount: m, MerchantName: "Magnum", Status: status, RiskScore: score, CreatedAt: at, UpdatedAt: at})
	if err := repo.Add(context.Background(), tx, domain.DayOf(at, time.UTC), noDecision); err != nil {
		t.Fatal(err)
	}
}

func intp(n int) *int { return &n }

// The queries must count in the bank's zone, not in the database's.
func TestStatsQueries(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	almaty, err := time.LoadLocation("Asia/Almaty")
	if err != nil {
		t.Fatal(err)
	}
	// Sunday 6 December 2026, 23:30 and 23:50 in Almaty; then Monday 00:10.
	sun := time.Date(2026, 12, 6, 23, 30, 0, 0, almaty)
	addAt(t, repo, sun, domain.StatusApproved, "100", domain.KZT, intp(10))
	addAt(t, repo, sun.Add(20*time.Minute), domain.StatusReview, "2500.50", domain.KZT, intp(100))
	addAt(t, repo, sun.Add(40*time.Minute), domain.StatusDeclined, "7", domain.USD, nil)
	addAt(t, repo, sun.Add(-48*time.Hour), domain.StatusReview, "1", domain.KZT, intp(45)) // outside, still waiting

	w := domain.Window{From: sun.Add(-time.Hour), To: sun.Add(2 * time.Hour)}

	tot, err := repo.Totals(ctx, w)
	if err != nil || tot.ByStatus.Total() != 3 || len(tot.AtRisk) != 2 ||
		tot.AtRisk[0] != (domain.Sum{Minor: 250050, Currency: domain.KZT}) || tot.AtRisk[1] != (domain.Sum{Minor: 700, Currency: domain.USD}) {
		t.Fatalf("totals: %v %+v", err, tot)
	}

	waiting, err := repo.Waiting(ctx)
	if err != nil || waiting.Count != 2 || !waiting.Oldest.Equal(sun.Add(-48*time.Hour)) {
		t.Fatalf("waiting: %v %+v", err, waiting)
	}

	days, err := repo.Activity(ctx, w, domain.BucketDay, almaty)
	if err != nil || len(days) != 2 {
		t.Fatalf("days: %v %+v", err, days)
	}
	filled := domain.FillActivity(w, domain.BucketDay, almaty, days)
	if len(filled) != 2 || filled[0].ByStatus.Total() != 2 || filled[1].ByStatus.Declined != 1 ||
		!filled[1].Start.Equal(time.Date(2026, 12, 7, 0, 0, 0, 0, almaty)) {
		t.Fatalf("filled days: %+v", filled)
	}
	hours, err := repo.Activity(ctx, w, domain.BucketHour, almaty)
	if err != nil || len(hours) != 2 {
		t.Fatalf("hours: %v %+v", err, hours)
	}

	perScore, unscored, err := repo.ScoreCounts(ctx, w)
	if err != nil || unscored != 1 || perScore[10] != 1 || perScore[100] != 1 {
		t.Fatalf("scores: %v %v %d", err, perScore, unscored)
	}

	cells, err := repo.Heatmap(ctx, w, almaty)
	if err != nil {
		t.Fatal(err)
	}
	grid := domain.FillHeatmap(cells)
	if sunday := grid[6*24+23]; sunday.Count != 2 || sunday.Flagged != 1 {
		t.Fatalf("Sunday 23: %+v", sunday)
	}
	if monday := grid[0]; monday.Count != 1 || monday.Flagged != 1 {
		t.Fatalf("Monday 00: %+v", monday)
	}
}
