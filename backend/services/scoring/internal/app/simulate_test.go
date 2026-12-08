package app_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/infra/memory"
)

// simFixture scores a small history with live rules, so a replay has
// something to compare with.
type simFixture struct {
	s                  *app.Service
	evals              *memory.Evaluations
	big, burst, casino *domain.Rule
	from, to           string
}

func newSimFixture(t *testing.T) *simFixture {
	t.Helper()
	ctx := context.Background()
	start := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC) // 11:00 in Almaty
	policy, _ := domain.NewPolicy(40, 80)
	f := &simFixture{evals: memory.NewEvaluations(),
		from: start.Add(-time.Hour).Format(time.RFC3339), to: start.Add(2 * time.Hour).Format(time.RFC3339)}
	f.s = app.NewService(memory.NewRules(), f.evals, policy, almaty, app.WithClock(func() time.Time { return start.Add(3 * time.Hour) }))
	f.big = addRule(t, f.s, "big", "amount_above", `{"min_amount":"1000","currency":"KZT"}`, 40)
	f.burst = addRule(t, f.s, "burst", "velocity", `{"max_count":2,"window_minutes":10}`, 50)
	f.casino = addRule(t, f.s, "casino", "merchant_keywords", `{"keywords":["casino"]}`, 60)

	acc := uuid.NewString()
	eval := func(amount, merchant string, minute int) {
		in := tx(acc, amount, start.Add(time.Duration(minute)*time.Minute))
		in.MerchantName = merchant
		if _, err := f.s.Evaluate(ctx, in); err != nil {
			t.Fatal(err)
		}
	}
	eval("500", "Magnum", 0)       // approve
	eval("5000", "Magnum", 1)      // big: review
	eval("100", "Royal Casino", 2) // casino + burst (3rd in 10 min): decline
	eval("100", "Magnum", 30)      // approve
	eval("900", "Small Shop", 31)  // approve
	return f
}

func (f *simFixture) simulate(t *testing.T, in app.SimulateInput) domain.Simulation {
	t.Helper()
	in.From, in.To = f.from, f.to
	sim, err := f.s.Simulate(context.Background(), in)
	if err != nil {
		t.Fatal(err)
	}
	return sim
}

func TestReplayWithoutChangesReproducesDecisions(t *testing.T) {
	f := newSimFixture(t)
	sim := f.simulate(t, app.SimulateInput{})
	want := domain.DecisionCounts{Approve: 3, Review: 1, Decline: 1}
	if sim.Evaluations != 5 || sim.Before != want || sim.After != want || len(sim.Transitions) != 0 || len(sim.Changed) != 0 {
		t.Fatalf("replay differs from live scoring: %+v", sim)
	}
	for _, r := range sim.Rules {
		if r.HitsBefore != r.HitsAfter {
			t.Errorf("rule %s: %d before, %d after", r.Name, r.HitsBefore, r.HitsAfter)
		}
	}
	if len(sim.Daily) != 1 || sim.Daily[0].Date != "2026-12-07" || sim.Daily[0].After != want {
		t.Fatalf("daily: %+v", sim.Daily)
	}
}

func TestReplayChanges(t *testing.T) {
	f := newSimFixture(t)
	reviewAt := 30
	sample := 1
	sim := f.simulate(t, app.SimulateInput{
		Changes: []app.ChangeInput{
			// 900 now counts as big.
			{Op: "replace", RuleID: string(f.big.ID()), Rule: &app.RuleInput{Name: "big", Kind: "amount_above",
				Params: json.RawMessage(`{"min_amount":"800","currency":"KZT"}`), Score: 40}},
			{Op: "disable", RuleID: string(f.casino.ID())},
			{Op: "add", Rule: &app.RuleInput{Name: "night", Kind: "night_time", Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 10}},
		},
		ReviewAt: &reviewAt,
		Sample:   &sample,
	})
	// casino purchase: 110 -> burst 50 = review; 900 purchase: approve -> review.
	if sim.Before != (domain.DecisionCounts{Approve: 3, Review: 1, Decline: 1}) ||
		sim.After != (domain.DecisionCounts{Approve: 2, Review: 3}) {
		t.Fatalf("after: %+v", sim)
	}
	if len(sim.Transitions) != 2 || sim.Transitions[0].From != domain.DecisionApprove || sim.Transitions[1].From != domain.DecisionDecline {
		t.Fatalf("transitions: %+v", sim.Transitions)
	}
	// Biggest score change first: the casino purchase lost 60 points.
	if len(sim.Changed) != 1 || sim.Changed[0].ScoreBefore != 100 || sim.Changed[0].ScoreAfter != 50 {
		t.Fatalf("changed: %+v", sim.Changed)
	}
	hits := map[string][2]int{}
	for _, r := range sim.Rules {
		hits[r.Name] = [2]int{r.HitsBefore, r.HitsAfter}
	}
	if hits["big"] != [2]int{1, 2} || hits["casino"] != [2]int{1, 0} || hits["night"] != [2]int{0, 0} || hits["burst"] != [2]int{1, 1} {
		t.Fatalf("rule hits: %v", hits)
	}
}

func TestReplayIsReadOnly(t *testing.T) {
	f := newSimFixture(t)
	ctx := context.Background()
	before, _ := f.s.RuleStats(ctx, f.from, f.to)
	f.simulate(t, app.SimulateInput{Changes: []app.ChangeInput{{Op: "disable", RuleID: string(f.big.ID())}}})
	after, _ := f.s.RuleStats(ctx, f.from, f.to)
	if before.Evaluations != after.Evaluations || len(before.Items) != len(after.Items) {
		t.Fatalf("stats changed: %+v -> %+v", before, after)
	}
	if r, _ := f.s.GetRule(ctx, string(f.big.ID())); !r.Enabled() {
		t.Fatal("disable reached the stored rule")
	}
}

func TestReplayReportsOldPurchases(t *testing.T) {
	f := newSimFixture(t)
	ctx := context.Background()
	at := time.Date(2026, 12, 7, 6, 45, 0, 0, time.UTC)
	kzt, _ := domain.ParseMoney("100", domain.KZT)
	// Stored before merchant names were kept.
	if _, err := f.evals.Save(ctx, domain.Evaluation{TransactionID: uuid.NewString(), AccountID: uuid.NewString(),
		Kind: "purchase", Amount: kzt, OccurredAt: at, Decision: domain.DecisionApprove, Hits: []domain.Hit{}, CreatedAt: at}); err != nil {
		t.Fatal(err)
	}
	sim := f.simulate(t, app.SimulateInput{})
	if sim.Incomplete != 1 || len(sim.IncompleteReasons) != 1 || sim.IncompleteReasons[0] != "merchant_name_missing" {
		t.Fatalf("incomplete: %d %v", sim.Incomplete, sim.IncompleteReasons)
	}
	// Without a merchant rule nothing is missing.
	sim = f.simulate(t, app.SimulateInput{Changes: []app.ChangeInput{{Op: "disable", RuleID: string(f.casino.ID())}}})
	if sim.Incomplete != 0 {
		t.Fatalf("incomplete without merchant rule: %d", sim.Incomplete)
	}
}

func TestSimulateValidation(t *testing.T) {
	f := newSimFixture(t)
	ctx := context.Background()
	low, big := 90, 101
	tooMany := make([]app.ChangeInput, 21)
	cases := map[string]app.SimulateInput{
		"from":                             {To: f.to},
		"to":                               {From: "2026-11-01T00:00:00Z", To: "2026-12-07T00:00:00Z"}, // 36 days
		"sample":                           {Sample: &big},
		"policy.review_at":                 {ReviewAt: &big},
		"policy.decline_at":                {ReviewAt: &low},
		"changes":                          {Changes: tooMany},
		"changes[0].op":                    {Changes: []app.ChangeInput{{Op: "delete"}}},
		"changes[0].rule_id":               {Changes: []app.ChangeInput{{Op: "disable", RuleID: "x"}}},
		"changes[1].rule_id":               {Changes: []app.ChangeInput{{Op: "disable", RuleID: string(f.big.ID())}, {Op: "disable", RuleID: uuid.NewString()}}},
		"changes[0].rule":                  {Changes: []app.ChangeInput{{Op: "add"}}},
		"changes[0].rule.params.max_count": {Changes: []app.ChangeInput{{Op: "replace", RuleID: string(f.burst.ID()), Rule: &app.RuleInput{Name: "burst", Kind: "velocity", Params: json.RawMessage(`{"max_count":0,"window_minutes":10}`), Score: 50}}}},
		"changes[0].rule.score":            {Changes: []app.ChangeInput{{Op: "add", Rule: &app.RuleInput{Name: "new one", Kind: "night_time", Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 0}}}},
	}
	for field, in := range cases {
		if in.From == "" && field != "from" {
			in.From = f.from
		}
		if in.To == "" {
			in.To = f.to
		}
		var ve *domain.ValidationError
		if _, err := f.s.Simulate(ctx, in); !errors.As(err, &ve) || ve.Field != field {
			t.Errorf("%s: %v", field, err)
		}
	}
	taken := app.SimulateInput{From: f.from, To: f.to, Changes: []app.ChangeInput{{Op: "add",
		Rule: &app.RuleInput{Name: "casino", Kind: "night_time", Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 5}}}}
	if _, err := f.s.Simulate(ctx, taken); !errors.Is(err, domain.ErrRuleNameTaken) {
		t.Errorf("taken name: %v", err)
	}
}

func TestSimulateCapsEvaluations(t *testing.T) {
	evals := memory.NewEvaluations()
	policy, _ := domain.NewPolicy(40, 80)
	s := app.NewService(memory.NewRules(), evals, policy, almaty)
	ctx := context.Background()
	at := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC)
	kzt, _ := domain.ParseMoney("1", domain.KZT)
	for i := range domain.MaxSimulateEvaluations + 1 {
		_, _ = evals.Save(ctx, domain.Evaluation{TransactionID: uuid.NewString(), AccountID: "a", Kind: "withdrawal", Amount: kzt,
			OccurredAt: at.Add(time.Duration(i) * time.Second), Decision: domain.DecisionApprove, Hits: []domain.Hit{}})
	}
	var ve *domain.ValidationError
	_, err := s.Simulate(ctx, app.SimulateInput{From: "2026-12-07T00:00:00Z", To: "2026-12-08T00:00:00Z"})
	if !errors.As(err, &ve) || ve.Field != "to" {
		t.Fatalf("cap: %v", err)
	}
}

// slowHistory answers velocity questions slowly, like a busy database.
type slowHistory struct{ *memory.Evaluations }

func (h slowHistory) CountRecent(ctx context.Context, account string, since, until time.Time, exclude string) (int, error) {
	select {
	case <-time.After(200 * time.Millisecond):
		return h.Evaluations.CountRecent(ctx, account, since, until, exclude)
	case <-ctx.Done():
		return 0, ctx.Err()
	}
}

func TestSimulateGivesUpOnSlowReplay(t *testing.T) {
	f := newSimFixture(t)
	policy, _ := domain.NewPolicy(40, 80)
	rules := memory.NewRules()
	slow := app.NewService(rules, slowHistory{f.evals}, policy, almaty, app.WithReplayTimeout(20*time.Millisecond))
	addRule(t, slow, "burst", "velocity", `{"max_count":2,"window_minutes":10}`, 50)
	var ve *domain.ValidationError
	if _, err := slow.Simulate(context.Background(), app.SimulateInput{From: f.from, To: f.to}); !errors.As(err, &ve) || ve.Field != "to" {
		t.Fatalf("timeout: %v", err)
	}
}
