package postgres_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/infra/postgres"
)

// Needs TEST_DATABASE_URL, see the accounts repository tests.
func newRepos(t *testing.T) (*postgres.Rules, *postgres.Evaluations) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pg.Open(ctx, pg.Config{URL: url})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(ctx, `DROP SCHEMA IF EXISTS scoring CASCADE`); err != nil {
		t.Fatal(err)
	}
	if err := pg.Migrate(ctx, pool, postgres.Schema, postgres.Migrations()); err != nil {
		t.Fatal(err)
	}
	return postgres.NewRules(pool), postgres.NewEvaluations(pool)
}

func TestSeededRulesLoad(t *testing.T) {
	rules, _ := newRepos(t)
	list, err := rules.List(context.Background())
	if err != nil || len(list) != 7 {
		t.Fatalf("seeded rules: %v %d", err, len(list))
	}
	for _, r := range list {
		if !r.Enabled() || r.Score() < 1 {
			t.Errorf("rule %s: %+v", r.Name(), r)
		}
	}
}

func TestRuleCreateUpdate(t *testing.T) {
	rules, _ := newRepos(t)
	ctx := context.Background()
	spec := domain.RuleSpec{Name: "Night owl", Kind: domain.KindNightTime, Params: json.RawMessage(`{"from_hour":1,"to_hour":5}`), Score: 20, Enabled: true}
	r, _ := domain.NewRule(domain.NewID(), spec, time.Now())
	if err := rules.Create(ctx, r); err != nil {
		t.Fatal(err)
	}
	dup, _ := domain.NewRule(domain.NewID(), spec, time.Now())
	if err := rules.Create(ctx, dup); !errors.Is(err, domain.ErrRuleNameTaken) {
		t.Fatalf("duplicate: %v", err)
	}

	spec.Enabled, spec.Score = false, 35
	if _, err := rules.Update(ctx, r.ID(), func(x *domain.Rule) error { return x.Change(spec, time.Now()) }); err != nil {
		t.Fatal(err)
	}
	got, err := rules.Get(ctx, r.ID())
	if err != nil || got.Enabled() || got.Score() != 35 || string(got.Condition().Params()) != `{"from_hour":1,"to_hour":5}` {
		t.Fatalf("after update: %v %+v", err, got)
	}

	spec.Name = "Large amount" // seeded name
	if _, err := rules.Update(ctx, r.ID(), func(x *domain.Rule) error { return x.Change(spec, time.Now()) }); !errors.Is(err, domain.ErrRuleNameTaken) {
		t.Fatalf("rename to taken name: %v", err)
	}
}

func TestEvaluateWithSeededRules(t *testing.T) {
	rules, evals := newRepos(t)
	ctx := context.Background()
	policy, _ := domain.NewPolicy(40, 80)
	almaty := time.FixedZone("ALA", 5*3600)
	s := app.NewService(rules, evals, policy, almaty)

	acc := uuid.NewString()
	noon := time.Date(2026, 12, 7, 7, 0, 0, 0, time.UTC) // 12:00 Almaty
	in := func(amount, merchant string, at time.Time) app.EvaluateInput {
		return app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: acc, Kind: "purchase",
			Amount: amount, Currency: "KZT", MerchantName: merchant, OccurredAt: at}
	}

	clean, err := s.Evaluate(ctx, in("1000", "Magnum", noon))
	if err != nil || clean.Decision != domain.DecisionApprove {
		t.Fatalf("clean: %v %+v", err, clean)
	}
	casinoBig, _ := s.Evaluate(ctx, in("600000", "Royal Casino", noon.Add(time.Minute)))
	if casinoBig.Decision != domain.DecisionDecline || casinoBig.Score != 100 || len(casinoBig.Hits) != 3 { // merchant, amount and the model
		t.Fatalf("casino: %+v", casinoBig)
	}
	stored, err := evals.Get(ctx, casinoBig.TransactionID)
	if err != nil || stored.Hits[0].RuleName != "High-risk merchant" || !stored.OccurredAt.Equal(casinoBig.OccurredAt) ||
		stored.MerchantName != "Royal Casino" {
		t.Fatalf("stored: %v %+v", err, stored)
	}

	// Four more quick purchases: the sixth within 10 minutes trips velocity.
	var last domain.Evaluation
	for i := 2; i <= 5; i++ {
		last, _ = s.Evaluate(ctx, in("100", "Magnum", noon.Add(time.Duration(i)*time.Minute)))
	}
	if last.Decision != domain.DecisionReview || last.Hits[0].Kind != domain.KindVelocity {
		t.Fatalf("velocity: %+v", last)
	}

	// Saving the same transaction twice keeps the first result.
	again, err := evals.Save(ctx, domain.Evaluation{TransactionID: clean.TransactionID, AccountID: acc,
		Amount: clean.Amount, OccurredAt: noon, Score: 99, Decision: domain.DecisionDecline, Hits: []domain.Hit{}, CreatedAt: time.Now()})
	if err != nil || again.Score != 0 || again.Decision != domain.DecisionApprove {
		t.Fatalf("second save: %v %+v", err, again)
	}
}

func TestTransferGraphRulesOnPostgres(t *testing.T) {
	rules, evals := newRepos(t)
	ctx := context.Background()
	policy, _ := domain.NewPolicy(40, 80)
	s := app.NewService(rules, evals, policy, time.UTC)
	at := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

	if list, _ := rules.List(ctx); len(list) != 7 {
		t.Fatalf("seeded rules: %d, want 7", len(list))
	}

	m := []string{uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()}
	outsider := uuid.NewString()
	n := 0
	transfer := func(from, to string) domain.Evaluation {
		n++
		ev, err := s.Evaluate(ctx, app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: from, Kind: "transfer",
			Amount: "1000", Currency: "KZT", CounterpartyAccountID: to, OccurredAt: at.Add(time.Duration(n) * 11 * time.Minute)})
		if err != nil {
			t.Fatal(err)
		}
		return ev
	}
	// Four mule accounts pass money along a chain, plus noise.
	transfer(m[0], m[1])
	transfer(m[1], m[2])
	transfer(m[2], m[3])
	transfer(m[0], m[2])
	transfer(m[1], m[3])
	transfer(outsider, m[0])

	// One hop around m3 reaches m1 and m2; the edges among {m1, m2, m3} are
	// m1->m3, m2->m3 and m1->m2.
	edges, err := evals.TransferNeighbourhood(ctx, []string{m[3]}, 1, at, at.Add(24*time.Hour), 100)
	if err != nil || len(edges) != 3 {
		t.Fatalf("1 hop around m3: %v %+v", err, edges)
	}

	// m3 -> m0 closes loops and sits inside the ring.
	ev := transfer(m[3], m[0])
	kinds := map[domain.Kind]bool{}
	for _, h := range ev.Hits {
		kinds[h.Kind] = true
	}
	if !kinds[domain.KindTransferCycle] || !kinds[domain.KindFraudRing] || ev.Decision != domain.DecisionDecline {
		t.Fatalf("ring transfer: %+v", ev)
	}
	got, err := evals.Get(ctx, ev.TransactionID)
	if err != nil || got.CounterpartyID != m[0] || got.Kind != "transfer" {
		t.Fatalf("stored edge: %v %+v", err, got)
	}
}

func TestCountHitsInWindow(t *testing.T) {
	rules, evals := newRepos(t)
	ctx := context.Background()
	policy, _ := domain.NewPolicy(40, 80)
	s := app.NewService(rules, evals, policy, time.UTC)
	noon := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	evaluate := func(amount, merchant string, at time.Time) {
		t.Helper()
		if _, err := s.Evaluate(ctx, app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: uuid.NewString(),
			Kind: "purchase", Amount: amount, Currency: "KZT", MerchantName: merchant, OccurredAt: at}); err != nil {
			t.Fatal(err)
		}
	}
	evaluate("600000", "Royal Casino", noon)           // large amount + merchant: decline
	evaluate("600000", "Magnum", noon.Add(time.Hour))  // large amount: review
	evaluate("10", "Magnum", noon.Add(2*time.Hour))    // nothing
	evaluate("600000", "Magnum", noon.Add(-time.Hour)) // outside the window

	n, hits, err := evals.CountHits(ctx, domain.Window{From: noon, To: noon.Add(3 * time.Hour)})
	if err != nil || n != 3 {
		t.Fatalf("count: %v %d", err, n)
	}
	large := hits["7a0c1e2b-0001-4000-8000-000000000001"]
	if large.Hits != 2 || large.Points != 80 || large.ByDecision != (domain.DecisionCounts{Review: 1, Decline: 1}) {
		t.Fatalf("large amount: %+v", large)
	}
	if merchant := hits["7a0c1e2b-0001-4000-8000-000000000004"]; merchant.Hits != 1 || merchant.ByDecision.Decline != 1 {
		t.Fatalf("merchant: %+v", merchant)
	}
	if len(hits) != 2 {
		t.Fatalf("hits: %+v", hits)
	}
}

// A replay without changes must reproduce live scoring, graph rules
// included: it reuses the same history loaders on the same rows.
func TestReplayMatchesLiveScoring(t *testing.T) {
	rules, evals := newRepos(t)
	ctx := context.Background()
	policy, _ := domain.NewPolicy(40, 80)
	s := app.NewService(rules, evals, policy, time.UTC)
	at := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

	m := []string{uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()}
	n := 0
	evaluate := func(in app.EvaluateInput) {
		t.Helper()
		n++
		in.TransactionID, in.Currency = uuid.NewString(), "KZT"
		in.OccurredAt = at.Add(time.Duration(n) * 7 * time.Minute)
		if _, err := s.Evaluate(ctx, in); err != nil {
			t.Fatal(err)
		}
	}
	transfer := func(from, to string) {
		evaluate(app.EvaluateInput{AccountID: from, Kind: "transfer", Amount: "1000", CounterpartyAccountID: to})
	}
	for _, p := range [][2]int{{0, 1}, {1, 2}, {2, 3}, {0, 2}, {1, 3}, {3, 0}} {
		transfer(m[p[0]], m[p[1]])
	}
	for range 7 { // a burst for the velocity rule
		evaluate(app.EvaluateInput{AccountID: m[0], Kind: "purchase", Amount: "100", MerchantName: "Royal Casino"})
	}

	from, to := at.Format(time.RFC3339), at.Add(24*time.Hour).Format(time.RFC3339)
	sim, err := s.Simulate(ctx, app.SimulateInput{From: from, To: to})
	if err != nil {
		t.Fatal(err)
	}
	if sim.Evaluations != 13 || sim.Before != sim.After || len(sim.Changed) != 0 || sim.Before.Decline == 0 || sim.Incomplete != 0 {
		t.Fatalf("replay differs: %+v", sim)
	}

	// Without the ring and loop rules the last transfer is no longer declined.
	sim, err = s.Simulate(ctx, app.SimulateInput{From: from, To: to, Changes: []app.ChangeInput{
		{Op: "disable", RuleID: "7a0c1e2b-0001-4000-8000-000000000005"},
		{Op: "disable", RuleID: "7a0c1e2b-0001-4000-8000-000000000006"},
	}})
	if err != nil || len(sim.Transitions) == 0 || sim.Transitions[0].To != domain.DecisionApprove {
		t.Fatalf("without graph rules: %v %+v", err, sim.Transitions)
	}

	// Rows stored before migration 0005 have no merchant name.
	if _, err := evals.Pool().Exec(ctx, `UPDATE scoring.evaluations SET merchant_name = '' WHERE kind = 'purchase'`); err != nil {
		t.Fatal(err)
	}
	sim, _ = s.Simulate(ctx, app.SimulateInput{From: from, To: to})
	if sim.Incomplete != 7 || sim.IncompleteReasons[0] != domain.ReasonMerchantNameMissing {
		t.Fatalf("incomplete: %d %v", sim.Incomplete, sim.IncompleteReasons)
	}

	page, err := evals.InWindow(ctx, domain.Window{From: at, To: at.Add(24 * time.Hour)}, 5)
	if err != nil || len(page) != 5 || !page[0].OccurredAt.Before(page[4].OccurredAt) || page[0].CounterpartyID != m[1] {
		t.Fatalf("in window: %v %+v", err, page)
	}
}

func TestHistorySummary(t *testing.T) {
	rules, evals := newRepos(t)
	ctx := context.Background()
	policy, _ := domain.NewPolicy(40, 80)
	s := app.NewService(rules, evals, policy, time.UTC)
	at := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
	acc, friend := uuid.NewString(), uuid.NewString()

	add := func(amount, to string, before time.Duration) string {
		t.Helper()
		in := app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: acc, Kind: "purchase", MerchantName: "Magnum",
			Amount: amount, Currency: "KZT", OccurredAt: at.Add(-before)}
		if to != "" {
			in.Kind, in.MerchantName, in.CounterpartyAccountID = "transfer", "", to
		}
		if _, err := s.Evaluate(ctx, in); err != nil {
			t.Fatal(err)
		}
		return in.TransactionID
	}
	add("9999", "", 31*24*time.Hour) // too old
	add("100", friend, 48*time.Hour)
	add("200", "", 3*time.Hour)
	add("400", "", 10*time.Minute) // the window includes its start
	add("1000", "", 5*time.Minute)
	self := add("5000", "", 0)

	h, err := evals.History(ctx, acc, friend, at, self)
	if want := (domain.AccountHistory{Count30d: 4, MedianMinor: 300_00, Count24h: 3, Count10m: 2, KnownRecipient: true}); err != nil || h != want {
		t.Fatalf("got %+v %v, want %+v", h, err, want)
	}
	if h, err = evals.History(ctx, acc, uuid.NewString(), at, self); err != nil || h.KnownRecipient {
		t.Fatalf("stranger: %+v %v", h, err)
	}
	if h, err = evals.History(ctx, uuid.NewString(), "", at, self); err != nil || h != (domain.AccountHistory{}) {
		t.Fatalf("new account: %+v %v", h, err)
	}
}
