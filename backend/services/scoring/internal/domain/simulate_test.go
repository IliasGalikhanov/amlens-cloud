package domain_test

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

func rule(t *testing.T, name string, kind domain.Kind, params string, score int) *domain.Rule {
	t.Helper()
	r, err := domain.NewRule(domain.NewID(), domain.RuleSpec{Name: name, Kind: kind, Params: json.RawMessage(params), Score: score, Enabled: true}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestApplyChanges(t *testing.T) {
	big := rule(t, "big", domain.KindAmountAbove, `{"min_amount":"1000","currency":"KZT"}`, 40)
	casino := rule(t, "casino", domain.KindMerchantKeywords, `{"keywords":["casino"]}`, 60)
	current := []*domain.Rule{big, casino}

	bigger, _ := domain.NewRule(big.ID(), domain.RuleSpec{Name: "bigger", Kind: domain.KindAmountAbove,
		Params: json.RawMessage(`{"min_amount":"500","currency":"KZT"}`), Score: 50, Enabled: true}, time.Now())
	night := rule(t, "night", domain.KindNightTime, `{"from_hour":0,"to_hour":6}`, 10)
	out, err := domain.ApplyChanges(current, []domain.RuleChange{
		{Op: domain.OpReplace, RuleID: big.ID(), Rule: bigger},
		{Op: domain.OpDisable, RuleID: casino.ID()},
		{Op: domain.OpAdd, Rule: night},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(out) != 3 || out[0].ID() != big.ID() || out[0].Name() != "bigger" || out[1].Enabled() || out[2] != night {
		t.Fatalf("candidates: %+v", out)
	}
	if !casino.Enabled() || current[0] != big {
		t.Fatal("current rules were modified")
	}
	if domain.NeedsMerchantName(out) || !domain.NeedsMerchantName(current) {
		t.Fatal("merchant rule detection")
	}

	var ve *domain.ValidationError
	if _, err := domain.ApplyChanges(current, []domain.RuleChange{{Op: domain.OpDisable, RuleID: casino.ID()},
		{Op: domain.OpDisable, RuleID: domain.NewID()}}); !errors.As(err, &ve) || ve.Field != "changes[1].rule_id" {
		t.Fatalf("unknown rule: %v", err)
	}
	dup := rule(t, "casino", domain.KindNightTime, `{"from_hour":0,"to_hour":6}`, 10)
	if _, err := domain.ApplyChanges(current, []domain.RuleChange{{Op: domain.OpAdd, Rule: dup}}); !errors.Is(err, domain.ErrRuleNameTaken) {
		t.Fatalf("taken name: %v", err)
	}
	if err := domain.WithFieldPrefix(domain.Invalid("score", "bad"), "changes[0].rule."); err.(*domain.ValidationError).Field != "changes[0].rule.score" {
		t.Fatalf("prefix: %v", err)
	}
}

func TestComparison(t *testing.T) {
	zone := time.FixedZone("ALA", 5*3600)
	// Three bank days: 6, 7 and 8 December in Almaty.
	w := domain.Window{From: time.Date(2026, 12, 5, 20, 0, 0, 0, time.UTC), To: time.Date(2026, 12, 8, 1, 0, 0, 0, time.UTC)}
	r1, r2 := domain.ID("r1"), domain.ID("r2")
	kzt, _ := domain.ParseMoney("100", domain.KZT)
	ev := func(id string, at time.Time, score int, d domain.Decision, hits ...domain.ID) domain.Evaluation {
		e := domain.Evaluation{TransactionID: id, Kind: "purchase", Amount: kzt, OccurredAt: at, Score: score, Decision: d}
		for _, h := range hits {
			e.Hits = append(e.Hits, domain.Hit{RuleID: h})
		}
		return e
	}
	day6 := time.Date(2026, 12, 6, 10, 0, 0, 0, zone)
	day8 := time.Date(2026, 12, 8, 5, 0, 0, 0, zone)

	c := domain.NewComparison(w, zone)
	c.Add(ev("a", day6, 0, domain.DecisionApprove), ev("a", day6, 0, domain.DecisionApprove), "")
	c.Add(ev("b", day6, 10, domain.DecisionApprove), ev("b", day6, 50, domain.DecisionReview, r2), "")
	c.Add(ev("c", day8, 90, domain.DecisionDecline, r1), ev("c", day8, 30, domain.DecisionApprove), domain.ReasonMerchantNameMissing)
	c.Add(ev("d", day8, 40, domain.DecisionReview, r1), ev("d", day8, 0, domain.DecisionApprove), "")

	before, _ := domain.NewRule("r1", domain.RuleSpec{Name: "one", Kind: domain.KindNightTime, Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 1}, time.Now())
	after, _ := domain.NewRule("r2", domain.RuleSpec{Name: "two", Kind: domain.KindNightTime, Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 1}, time.Now())
	sim := c.Result([]*domain.Rule{before}, []*domain.Rule{before, after}, 2)

	if sim.Evaluations != 4 || sim.Before != (domain.DecisionCounts{Approve: 2, Review: 1, Decline: 1}) ||
		sim.After != (domain.DecisionCounts{Approve: 3, Review: 1}) {
		t.Fatalf("totals: %+v", sim)
	}
	if len(sim.Daily) != 3 || sim.Daily[1].Date != "2026-12-07" || sim.Daily[1].Before != (domain.DecisionCounts{}) ||
		sim.Daily[2].After.Approve != 2 {
		t.Fatalf("daily: %+v", sim.Daily)
	}
	want := []domain.Transition{
		{From: domain.DecisionApprove, To: domain.DecisionReview, Count: 1},
		{From: domain.DecisionReview, To: domain.DecisionApprove, Count: 1},
		{From: domain.DecisionDecline, To: domain.DecisionApprove, Count: 1},
	}
	if len(sim.Transitions) != 3 || sim.Transitions[0] != want[0] || sim.Transitions[1] != want[1] || sim.Transitions[2] != want[2] {
		t.Fatalf("transitions: %+v", sim.Transitions)
	}
	if len(sim.Changed) != 2 || sim.Changed[0].TransactionID != "c" || sim.Changed[1].TransactionID != "b" {
		t.Fatalf("changed sample: %+v", sim.Changed)
	}
	if len(sim.Rules) != 2 || sim.Rules[0] != (domain.RuleComparison{RuleID: "r2", Name: "two", HitsAfter: 1}) ||
		sim.Rules[1] != (domain.RuleComparison{RuleID: "r1", Name: "one", HitsBefore: 2}) {
		t.Fatalf("rules: %+v", sim.Rules)
	}
	if sim.Incomplete != 1 || len(sim.IncompleteReasons) != 1 {
		t.Fatalf("incomplete: %d %v", sim.Incomplete, sim.IncompleteReasons)
	}
}

func TestIncompleteOnlyForOldPurchasesWithMerchantRule(t *testing.T) {
	casino := rule(t, "casino", domain.KindMerchantKeywords, `{"keywords":["casino"]}`, 60)
	old := domain.Evaluation{Kind: "purchase"}
	if domain.IncompleteFor(old, []*domain.Rule{casino}) != domain.ReasonMerchantNameMissing {
		t.Fatal("old purchase not reported")
	}
	if domain.IncompleteFor(old, nil) != "" || domain.IncompleteFor(domain.Evaluation{Kind: "transfer"}, []*domain.Rule{casino}) != "" ||
		domain.IncompleteFor(domain.Evaluation{Kind: "purchase", MerchantName: "Magnum"}, []*domain.Rule{casino}) != "" {
		t.Fatal("reported without need")
	}
}
