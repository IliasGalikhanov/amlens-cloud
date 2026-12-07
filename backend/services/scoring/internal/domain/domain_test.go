package domain

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

var now = time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

func rule(t *testing.T, kind Kind, params string, score int) *Rule {
	t.Helper()
	r, err := NewRule(NewID(), RuleSpec{Name: string(kind) + " rule", Kind: kind, Params: json.RawMessage(params), Score: score, Enabled: true}, now)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func kzt(amount string) Money {
	m, _ := ParseMoney(amount, KZT)
	return m
}

func TestParseConditionValidation(t *testing.T) {
	bad := map[Kind]string{
		KindAmountAbove:      `{"min_amount":"0","currency":"KZT"}`,
		KindVelocity:         `{"max_count":0,"window_minutes":10}`,
		KindNightTime:        `{"from_hour":5,"to_hour":5}`,
		KindMerchantKeywords: `{"keywords":[]}`,
		"unknown":            `{}`,
	}
	for kind, params := range bad {
		var ve *ValidationError
		if _, err := ParseCondition(kind, json.RawMessage(params)); !errors.As(err, &ve) {
			t.Errorf("%s %s accepted: %v", kind, params, err)
		}
	}
	if _, err := ParseCondition(KindVelocity, json.RawMessage(`{"max_count":5,"window_minutes":10,"extra":1}`)); err == nil {
		t.Error("unknown parameter accepted")
	}
}

func TestConditions(t *testing.T) {
	cases := []struct {
		name  string
		rule  *Rule
		facts Facts
		fires bool
	}{
		{"large amount", rule(t, KindAmountAbove, `{"min_amount":"500000","currency":"KZT"}`, 40), Facts{Amount: kzt("500000")}, true},
		{"small amount", rule(t, KindAmountAbove, `{"min_amount":"500000","currency":"KZT"}`, 40), Facts{Amount: kzt("499999.99")}, false},
		{"other currency", rule(t, KindAmountAbove, `{"min_amount":"100","currency":"USD"}`, 40), Facts{Amount: kzt("1000000")}, false},
		{"velocity hit", rule(t, KindVelocity, `{"max_count":5,"window_minutes":10}`, 50), Facts{RecentCounts: map[time.Duration]int{10 * time.Minute: 5}}, true},
		{"velocity quiet", rule(t, KindVelocity, `{"max_count":5,"window_minutes":10}`, 50), Facts{RecentCounts: map[time.Duration]int{10 * time.Minute: 4}}, false},
		{"night", rule(t, KindNightTime, `{"from_hour":0,"to_hour":6}`, 15), Facts{LocalHour: 3}, true},
		{"day", rule(t, KindNightTime, `{"from_hour":0,"to_hour":6}`, 15), Facts{LocalHour: 6}, false},
		{"wrap night", rule(t, KindNightTime, `{"from_hour":23,"to_hour":5}`, 15), Facts{LocalHour: 23}, true},
		{"wrap day", rule(t, KindNightTime, `{"from_hour":23,"to_hour":5}`, 15), Facts{LocalHour: 12}, false},
		{"merchant", rule(t, KindMerchantKeywords, `{"keywords":["Casino","bet"]}`, 60), Facts{MerchantName: "Royal CASINO Almaty"}, true},
		{"clean merchant", rule(t, KindMerchantKeywords, `{"keywords":["casino"]}`, 60), Facts{MerchantName: "Magnum"}, false},
	}
	for _, c := range cases {
		if fired, _ := c.rule.Condition().Check(c.facts); fired != c.fires {
			t.Errorf("%s: fired=%v", c.name, fired)
		}
	}
}

func TestEvaluateAddsScoresAndDecides(t *testing.T) {
	policy, _ := NewPolicy(40, 80)
	big := rule(t, KindAmountAbove, `{"min_amount":"500000","currency":"KZT"}`, 40)
	night := rule(t, KindNightTime, `{"from_hour":0,"to_hour":6}`, 15)
	casino := rule(t, KindMerchantKeywords, `{"keywords":["casino"]}`, 60)
	off := rule(t, KindMerchantKeywords, `{"keywords":["magnum"]}`, 90)
	_ = off.Change(RuleSpec{Name: "disabled", Kind: KindMerchantKeywords, Params: off.Condition().Params(), Score: 90, Enabled: false}, now)
	rules := []*Rule{big, night, casino, off}

	quiet := Evaluate(rules, Facts{Amount: kzt("1000"), MerchantName: "Magnum", LocalHour: 12}, policy, now)
	if quiet.Score != 0 || quiet.Decision != DecisionApprove || len(quiet.Hits) != 0 {
		t.Fatalf("quiet: %+v", quiet)
	}
	review := Evaluate(rules, Facts{Amount: kzt("600000"), LocalHour: 3}, policy, now)
	if review.Score != 55 || review.Decision != DecisionReview || review.Hits[0].RuleID != big.ID() {
		t.Fatalf("review: %+v", review)
	}
	decline := Evaluate(rules, Facts{Amount: kzt("600000"), MerchantName: "casino", LocalHour: 3}, policy, now)
	if decline.Score != 100 || decline.Decision != DecisionDecline || decline.Hits[0].RuleID != casino.ID() {
		t.Fatalf("decline must cap at 100: %+v", decline)
	}
}

func TestPolicyAndRuleValidation(t *testing.T) {
	if _, err := NewPolicy(80, 40); err == nil {
		t.Fatal("inverted thresholds accepted")
	}
	if _, err := NewRule(NewID(), RuleSpec{Name: "x", Kind: KindNightTime, Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 10}, now); err == nil {
		t.Fatal("short name accepted")
	}
	if _, err := NewRule(NewID(), RuleSpec{Name: "night", Kind: KindNightTime, Params: json.RawMessage(`{"from_hour":0,"to_hour":6}`), Score: 101}, now); err == nil {
		t.Fatal("score above 100 accepted")
	}
}

func TestVelocityWindowsAreDeduplicated(t *testing.T) {
	a := rule(t, KindVelocity, `{"max_count":5,"window_minutes":10}`, 50)
	b := rule(t, KindVelocity, `{"max_count":20,"window_minutes":10}`, 80)
	c := rule(t, KindVelocity, `{"max_count":50,"window_minutes":60}`, 30)
	if w := VelocityWindows([]*Rule{a, b, c}); len(w) != 2 {
		t.Fatalf("windows: %v", w)
	}
}

func TestParamsRoundTrip(t *testing.T) {
	r := rule(t, KindMerchantKeywords, `{"keywords":[" Casino ","BET"]}`, 60)
	again, err := ParseCondition(r.Kind(), r.Condition().Params())
	if err != nil || string(again.Params()) != `{"keywords":["casino","bet"]}` {
		t.Fatalf("%v %s", err, again.Params())
	}
}
