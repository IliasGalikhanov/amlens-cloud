package domain

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func modelFacts(t *testing.T, kind, amount string, hour int, h AccountHistory) Facts {
	t.Helper()
	m, err := ParseMoney(amount, KZT)
	if err != nil {
		t.Fatal(err)
	}
	return Facts{Kind: kind, Amount: m, LocalHour: hour, History: &h}
}

func TestModelRiskCatchesWhatFixedLimitsMiss(t *testing.T) {
	c := ModelRisk{MinRisk: 10}
	usual := AccountHistory{Count30d: 30, MedianMinor: 10_000_00, Count24h: 1}

	if fired, detail := c.Check(modelFacts(t, "purchase", "9000", 14, usual)); fired {
		t.Errorf("ordinary purchase: %s", detail)
	}
	if fired, detail := c.Check(modelFacts(t, "purchase", "300000", 16, usual)); fired {
		t.Errorf("expensive purchase in the day: %s", detail)
	}

	// 450 000 < 500 000, 4 < 5 transactions, 23:xx is before midnight.
	drain := AccountHistory{Count30d: 30, MedianMinor: 10_000_00, Count24h: 5, Count10m: 4}
	fired, detail := c.Check(modelFacts(t, "transfer", "450000", 23, drain))
	if want := "model risk 99%: amount 45.0 times the usual, 4 transactions in 10 min before it, new recipient"; !fired || detail != want {
		t.Errorf("got %v %q, want %q", fired, detail, want)
	}
}

func TestModelRiskSkipsWhatItCannotJudge(t *testing.T) {
	c := ModelRisk{MinRisk: 1}
	drain := AccountHistory{Count30d: 30, MedianMinor: 10_000_00, Count24h: 5, Count10m: 4}

	f := modelFacts(t, "transfer", "450000", 23, drain)
	f.Amount.currency = USD
	if fired, _ := c.Check(f); fired {
		t.Error("fired on a currency the model does not know")
	}
	f = modelFacts(t, "transfer", "450000", 23, drain)
	f.History = nil
	if fired, _ := c.Check(f); fired {
		t.Error("fired without history")
	}
	if fired, _ := c.Check(modelFacts(t, "transfer", "0", 23, drain)); fired {
		t.Error("fired on a zero amount")
	}
}

func TestModelRuleParams(t *testing.T) {
	c, err := ParseCondition(KindModel, json.RawMessage(`{"min_risk":10}`))
	if err != nil || string(c.Params()) != `{"min_risk":10}` {
		t.Fatalf("%v %v", c, err)
	}
	for _, p := range []string{`{}`, `{"min_risk":0}`, `{"min_risk":100}`, `{"limit":5}`} {
		if _, err := ParseCondition(KindModel, json.RawMessage(p)); err == nil || !strings.Contains(err.Error(), "min_risk") && !strings.Contains(err.Error(), "limit") {
			t.Errorf("%s: %v", p, err)
		}
	}
}

func TestModelNeverDeclines(t *testing.T) {
	now := time.Date(2026, 12, 7, 18, 0, 0, 0, time.UTC)
	policy, _ := NewPolicy(40, 80)
	rule := func(kind Kind, params string, score int) *Rule {
		r, err := NewRule(NewID(), RuleSpec{Name: string(kind), Kind: kind, Params: json.RawMessage(params), Score: score, Enabled: true}, now)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	f := modelFacts(t, "transfer", "450000", 23, AccountHistory{Count30d: 30, MedianMinor: 10_000_00, Count24h: 5, Count10m: 4})
	model := rule(KindModel, `{"min_risk":10}`, 40)
	amount := func(score int) *Rule {
		return rule(KindAmountAbove, `{"min_amount":"400000","currency":"KZT"}`, score)
	}

	for _, c := range []struct {
		rules    []*Rule
		score    int
		decision Decision
	}{
		{[]*Rule{model}, 40, DecisionReview},
		{[]*Rule{model, amount(50)}, 79, DecisionReview}, // 90 without the limit
		{[]*Rule{model, amount(80)}, 100, DecisionDecline},
	} {
		if ev := Evaluate(c.rules, f, policy, now); ev.Score != c.score || ev.Decision != c.decision || len(ev.Hits) != len(c.rules) {
			t.Errorf("%d rules: %d %s, want %d %s", len(c.rules), ev.Score, ev.Decision, c.score, c.decision)
		}
	}
}
