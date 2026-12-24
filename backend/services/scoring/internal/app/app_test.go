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

var almaty = time.FixedZone("ALA", 5*3600)

func newService(t *testing.T) *app.Service {
	t.Helper()
	policy, _ := domain.NewPolicy(40, 80)
	return app.NewService(memory.NewRules(), memory.NewEvaluations(), policy, almaty)
}

func addRule(t *testing.T, s *app.Service, name, kind, params string, score int) *domain.Rule {
	t.Helper()
	r, err := s.CreateRule(context.Background(), app.RuleInput{Name: name, Kind: kind, Params: json.RawMessage(params), Score: score})
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func tx(account string, amount string, at time.Time) app.EvaluateInput {
	return app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: account, Kind: "purchase",
		Amount: amount, Currency: "KZT", MerchantName: "Magnum", OccurredAt: at}
}

func TestVelocityCountsEarlierTransactions(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	addRule(t, s, "burst", "velocity", `{"max_count":3,"window_minutes":10}`, 50)
	acc := uuid.NewString()
	start := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC) // 11:00 in Almaty

	var last domain.Evaluation
	for i := range 4 {
		ev, err := s.Evaluate(ctx, tx(acc, "100", start.Add(time.Duration(i)*time.Minute)))
		if err != nil {
			t.Fatal(err)
		}
		last = ev
	}
	if last.Decision != domain.DecisionReview || last.Score != 50 || last.Hits[0].RuleName != "burst" {
		t.Fatalf("4th in 10 min: %+v", last)
	}
	// Twenty minutes later the window is empty again.
	later, _ := s.Evaluate(ctx, tx(acc, "100", start.Add(25*time.Minute)))
	if later.Decision != domain.DecisionApprove {
		t.Fatalf("after window: %+v", later)
	}
	// Another account is not affected.
	other, _ := s.Evaluate(ctx, tx(uuid.NewString(), "100", start.Add(3*time.Minute)))
	if other.Score != 0 {
		t.Fatalf("other account: %+v", other)
	}
}

func TestNightRuleUsesBankTimeZone(t *testing.T) {
	s := newService(t)
	addRule(t, s, "night", "night_time", `{"from_hour":0,"to_hour":6}`, 45)
	// 20:30 UTC = 01:30 in Almaty.
	ev, err := s.Evaluate(context.Background(), tx(uuid.NewString(), "100", time.Date(2026, 12, 7, 20, 30, 0, 0, time.UTC)))
	if err != nil || ev.Decision != domain.DecisionReview {
		t.Fatalf("%v %+v", err, ev)
	}
}

func TestEvaluateIsIdempotent(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	in := tx(uuid.NewString(), "100", time.Now())
	first, _ := s.Evaluate(ctx, in)

	// A rule added afterwards must not change the stored answer.
	addRule(t, s, "everything", "amount_above", `{"min_amount":"1","currency":"KZT"}`, 90)
	again, err := s.Evaluate(ctx, in)
	if err != nil || again.Decision != first.Decision || again.Score != first.Score {
		t.Fatalf("retry changed the decision: %+v vs %+v", again, first)
	}
	got, err := s.GetEvaluation(ctx, in.TransactionID)
	if err != nil || got.TransactionID != in.TransactionID {
		t.Fatalf("get: %v", err)
	}
}

func TestRuleManagement(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	r := addRule(t, s, "big", "amount_above", `{"min_amount":"1000","currency":"KZT"}`, 90)

	if _, err := s.CreateRule(ctx, app.RuleInput{Name: "big", Kind: "night_time", Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 1}); !errors.Is(err, domain.ErrRuleNameTaken) {
		t.Fatalf("duplicate name: %v", err)
	}
	off := false
	if _, err := s.UpdateRule(ctx, string(r.ID()), app.RuleInput{Name: "big", Kind: "amount_above",
		Params: json.RawMessage(`{"min_amount":"1000","currency":"KZT"}`), Score: 90, Enabled: &off}); err != nil {
		t.Fatal(err)
	}
	ev, _ := s.Evaluate(ctx, tx(uuid.NewString(), "5000", time.Now()))
	if ev.Score != 0 {
		t.Fatalf("disabled rule fired: %+v", ev)
	}
	if _, err := s.UpdateRule(ctx, string(r.ID()), app.RuleInput{Name: "big", Kind: "velocity", Params: json.RawMessage(`{}`), Score: 5}); err == nil {
		t.Fatal("invalid params accepted")
	}
	if _, err := s.GetRule(ctx, "nope"); !errors.Is(err, domain.ErrRuleNotFound) {
		t.Fatalf("bad id: %v", err)
	}
}

func TestEvaluateValidation(t *testing.T) {
	s := newService(t)
	cases := map[string]app.EvaluateInput{
		"transaction_id": {TransactionID: "x", AccountID: uuid.NewString(), Amount: "1", Currency: "KZT", OccurredAt: time.Now()},
		"currency":       {TransactionID: uuid.NewString(), AccountID: uuid.NewString(), Amount: "1", Currency: "XXX", OccurredAt: time.Now()},
		"occurred_at":    {TransactionID: uuid.NewString(), AccountID: uuid.NewString(), Amount: "1", Currency: "KZT"},
	}
	for field, in := range cases {
		var ve *domain.ValidationError
		if _, err := s.Evaluate(context.Background(), in); !errors.As(err, &ve) || ve.Field != field {
			t.Errorf("%s: %v", field, err)
		}
	}
}

func TestGraphRulesUseTransferHistory(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	addRule(t, s, "loop", "transfer_cycle", `{"max_length":4,"window_hours":168}`, 60)
	a, b, c := uuid.NewString(), uuid.NewString(), uuid.NewString()
	at := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC)
	transfer := func(from, to string, minute int) domain.Evaluation {
		ev, err := s.Evaluate(ctx, app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: from, Kind: "transfer",
			Amount: "1000", Currency: "KZT", CounterpartyAccountID: to, OccurredAt: at.Add(time.Duration(minute) * time.Minute)})
		if err != nil {
			t.Fatal(err)
		}
		return ev
	}
	if ev := transfer(a, b, 0); ev.Score != 0 {
		t.Fatalf("first hop: %+v", ev)
	}
	if ev := transfer(b, c, 1); ev.Score != 0 {
		t.Fatalf("second hop: %+v", ev)
	}
	ev := transfer(c, a, 2) // money comes back to a
	if ev.Decision != domain.DecisionDecline && ev.Decision != domain.DecisionReview || ev.Hits[0].Kind != domain.KindTransferCycle {
		t.Fatalf("loop: %+v", ev)
	}
	if _, err := s.Evaluate(ctx, app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: a, Kind: "transfer",
		Amount: "1", Currency: "KZT", CounterpartyAccountID: "nope", OccurredAt: at}); err == nil {
		t.Fatal("bad counterparty accepted")
	}
}

func TestRuleStatsCountHitsInWindow(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	policy, _ := domain.NewPolicy(40, 80)
	s := app.NewService(memory.NewRules(), memory.NewEvaluations(), policy, almaty, app.WithClock(func() time.Time { return now }))
	big := addRule(t, s, "big", "amount_above", `{"min_amount":"1000","currency":"KZT"}`, 50)
	addRule(t, s, "never", "merchant_keywords", `{"keywords":["casino"]}`, 10)

	for _, at := range []time.Time{now.Add(-time.Hour), now.Add(-2 * time.Hour), now.Add(-30 * time.Hour)} {
		if _, err := s.Evaluate(ctx, tx(uuid.NewString(), "5000", at)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Evaluate(ctx, tx(uuid.NewString(), "10", now.Add(-time.Hour))); err != nil {
		t.Fatal(err)
	}

	res, err := s.RuleStats(ctx, "", "")
	if err != nil {
		t.Fatal(err)
	}
	if res.Evaluations != 3 || len(res.Items) != 2 {
		t.Fatalf("result: %+v", res)
	}
	top := res.Items[0]
	if top.Rule.ID() != big.ID() || top.Hits != 2 || top.Points != 100 || top.ByDecision.Review != 2 || res.Items[1].Hits != 0 {
		t.Fatalf("items: %+v", res.Items)
	}

	var ve *domain.ValidationError
	if _, err := s.RuleStats(ctx, "2026-01-01T00:00:00Z", ""); !errors.As(err, &ve) || ve.Field != "to" {
		t.Fatalf("too long: %v", err)
	}
	if _, err := s.RuleStats(ctx, "", "soon"); !errors.As(err, &ve) || ve.Field != "to" {
		t.Fatalf("bad to: %v", err)
	}
}

func TestModelRuleUsesAccountHistory(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	addRule(t, s, "model", "ml_model", `{"min_risk":10}`, 40)
	acc := uuid.NewString()
	start := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC) // 13:00 in Almaty

	for day := range 6 {
		ev, err := s.Evaluate(ctx, tx(acc, "10000", start.AddDate(0, 0, day)))
		if err != nil || ev.Decision != domain.DecisionApprove {
			t.Fatalf("ordinary day %d: %v %+v", day, err, ev)
		}
	}
	// The account is drained to strangers late in the evening.
	var last domain.Evaluation
	for i := range 3 {
		var err error
		last, err = s.Evaluate(ctx, app.EvaluateInput{TransactionID: uuid.NewString(), AccountID: acc, Kind: "transfer",
			Amount: "450000", Currency: "KZT", CounterpartyAccountID: uuid.NewString(),
			OccurredAt: start.AddDate(0, 0, 6).Add(10*time.Hour + time.Duration(i)*time.Minute)})
		if err != nil {
			t.Fatal(err)
		}
	}
	if last.Decision != domain.DecisionReview || len(last.Hits) != 1 || last.Hits[0].Kind != domain.KindModel {
		t.Fatalf("drain: %+v", last)
	}
}
