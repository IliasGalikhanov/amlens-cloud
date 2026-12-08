package domain_test

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

func TestNewWindowLimits(t *testing.T) {
	to := time.Date(2026, 12, 7, 0, 0, 0, 0, time.UTC)
	var ve *domain.ValidationError
	if _, err := domain.NewWindow(to, to, domain.MaxStatsWindow); !errors.As(err, &ve) || ve.Field != "from" {
		t.Fatalf("empty window: %v", err)
	}
	if _, err := domain.NewWindow(to.AddDate(0, 0, -32), to, domain.MaxSimulateWindow); !errors.As(err, &ve) || ve.Field != "to" {
		t.Fatalf("32 days to simulate: %v", err)
	}
	if w, err := domain.NewWindow(to.AddDate(0, 0, -31), to, domain.MaxSimulateWindow); err != nil || !w.To.Equal(to) {
		t.Fatalf("31 days: %v", err)
	}
}

func TestRuleStatsListsSilentRules(t *testing.T) {
	mk := func(name string) *domain.Rule {
		r, err := domain.NewRule(domain.NewID(), domain.RuleSpec{Name: name, Kind: domain.KindNightTime,
			Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 10, Enabled: true}, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	quiet, loud, alsoQuiet := mk("b quiet"), mk("loud"), mk("a quiet")
	stats := domain.RuleStats([]*domain.Rule{quiet, loud, alsoQuiet}, map[domain.ID]domain.RuleHits{
		loud.ID():      {Hits: 3, Points: 30, ByDecision: domain.DecisionCounts{Review: 3}},
		domain.NewID(): {Hits: 9}, // a rule that no longer exists
	})
	if len(stats) != 3 || stats[0].Rule != loud || stats[0].ByDecision.Review != 3 ||
		stats[1].Rule != alsoQuiet || stats[2].Rule != quiet || stats[2].Hits != 0 {
		t.Fatalf("order: %+v", stats)
	}
}
