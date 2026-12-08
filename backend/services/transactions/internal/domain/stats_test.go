package domain_test

import (
	"errors"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

var ala = time.FixedZone("ALA", 5*3600)

func TestNewWindow(t *testing.T) {
	to := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		from  time.Time
		field string
	}{
		{to, "from"},                  // empty
		{to.Add(time.Hour), "from"},   // reversed
		{to.AddDate(0, 0, -93), "to"}, // too long
		{to.AddDate(0, 0, -92), ""},   // exactly the limit
	}
	for _, c := range cases {
		_, err := domain.NewWindow(c.from, to, domain.MaxStatsWindow)
		var ve *domain.ValidationError
		if c.field == "" && err != nil || c.field != "" && (!errors.As(err, &ve) || ve.Field != c.field) {
			t.Errorf("from %s: %v, want field %q", c.from, err, c.field)
		}
	}
	w, _ := domain.NewWindow(to.Add(-24*time.Hour), to, domain.MaxStatsWindow)
	if p := w.Previous(); !p.To.Equal(w.From) || !p.From.Equal(w.From.Add(-24*time.Hour)) {
		t.Fatalf("previous: %+v", p)
	}
}

func TestFillActivityHourlyAndDaily(t *testing.T) {
	// 18:30 UTC = 23:30 in Almaty, until 21:00 UTC = 02:00 the next day.
	w := domain.Window{From: time.Date(2026, 12, 6, 18, 30, 0, 0, time.UTC), To: time.Date(2026, 12, 6, 21, 0, 0, 0, time.UTC)}
	found := []domain.ActivityBucket{{Start: time.Date(2026, 12, 7, 1, 0, 0, 0, ala), ByStatus: domain.StatusCounts{Approved: 2}}}

	hours := domain.FillActivity(w, domain.BucketHour, ala, found)
	if len(hours) != 3 {
		t.Fatalf("hours: %d", len(hours))
	}
	if !hours[0].Start.Equal(time.Date(2026, 12, 6, 23, 0, 0, 0, ala)) || hours[0].ByStatus.Total() != 0 {
		t.Errorf("first bucket holds from: %+v", hours[0])
	}
	if hours[2].ByStatus.Approved != 2 {
		t.Errorf("found bucket lost: %+v", hours)
	}

	days := domain.FillActivity(w, domain.BucketDay, ala, nil)
	if len(days) != 2 || !days[1].Start.Equal(time.Date(2026, 12, 7, 0, 0, 0, 0, ala)) {
		t.Fatalf("days: %+v", days)
	}
}

func TestParseBucketAndWidth(t *testing.T) {
	if b, err := domain.ParseBucket(""); err != nil || b != domain.BucketHour || b.Longest() != 7*24*time.Hour {
		t.Fatalf("default bucket: %v %v", b, err)
	}
	if _, err := domain.ParseBucket("week"); err == nil {
		t.Fatal("week accepted")
	}
	if w, err := domain.ParseBinWidth(0); err != nil || w != 10 {
		t.Fatalf("default width: %d %v", w, err)
	}
	if _, err := domain.ParseBinWidth(7); err == nil {
		t.Fatal("width 7 accepted")
	}
}

func TestScoreBinsPutHundredInLastBin(t *testing.T) {
	bins := domain.ScoreBins(20, map[int]int{0: 1, 19: 2, 20: 3, 99: 4, 100: 5})
	want := []domain.ScoreBin{{0, 19, 3}, {20, 39, 3}, {40, 59, 0}, {60, 79, 0}, {80, 100, 9}}
	if len(bins) != len(want) {
		t.Fatalf("bins: %+v", bins)
	}
	for i := range want {
		if bins[i] != want[i] {
			t.Errorf("bin %d: %+v, want %+v", i, bins[i], want[i])
		}
	}
	if n := len(domain.ScoreBins(5, nil)); n != 20 {
		t.Errorf("width 5: %d bins", n)
	}
}

func TestFillHeatmap(t *testing.T) {
	cells := domain.FillHeatmap([]domain.HeatCell{
		{Weekday: 7, Hour: 23, Count: 2, Flagged: 1},
		{Weekday: 7, Hour: 23, Count: 1},
		{Weekday: 1, Hour: 0, Count: 4},
	})
	if len(cells) != 168 || cells[0] != (domain.HeatCell{Weekday: 1, Hour: 0, Count: 4}) ||
		cells[167] != (domain.HeatCell{Weekday: 7, Hour: 23, Count: 3, Flagged: 1}) {
		t.Fatalf("cells: first %+v last %+v", cells[0], cells[167])
	}
	if domain.ISOWeekday(time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)) != 7 { // a Sunday
		t.Error("Sunday is not 7")
	}
}

func TestTotalsSumRiskPerCurrency(t *testing.T) {
	var b domain.TotalsBuilder
	b.Add(domain.StatusApproved, domain.KZT, 3, 300)
	b.Add(domain.StatusReview, domain.USD, 1, 150)
	b.Add(domain.StatusDeclined, domain.KZT, 2, 1_000_000_000_000_000_000) // past a single Money's limit
	tot := b.Totals()
	if tot.ByStatus.Total() != 6 || len(tot.AtRisk) != 2 || tot.AtRisk[0].Currency != domain.KZT ||
		tot.AtRisk[0].Amount() != "10000000000000000.00" || tot.AtRisk[1].Amount() != "1.50" {
		t.Fatalf("totals: %+v", tot)
	}
	if empty := (&domain.TotalsBuilder{}).Totals(); empty.AtRisk == nil {
		t.Fatal("at_risk must be an empty list, not null")
	}
}
