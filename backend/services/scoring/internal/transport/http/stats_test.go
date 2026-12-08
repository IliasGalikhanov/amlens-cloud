package http_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
)

func TestRuleStatsOverHTTP(t *testing.T) {
	a := newAPI(t)
	a.do(auth.RoleAdmin, "POST", "/api/v1/rules", `{"name":"big","kind":"amount_above","params":{"min_amount":"1000","currency":"KZT"},"score":90}`)
	a.do(auth.RoleAdmin, "POST", "/api/v1/rules", `{"name":"night","kind":"night_time","params":{"from_hour":0,"to_hour":6},"score":5,"enabled":false}`)
	at := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	if code, _ := a.do(auth.RoleService, "POST", "/api/v1/evaluations", `{"transaction_id":"`+uuid.NewString()+
		`","account_id":"`+uuid.NewString()+`","kind":"purchase","amount":"5000","currency":"KZT","merchant_name":"Magnum","occurred_at":"`+at+`"}`); code != 200 {
		t.Fatalf("evaluate: %d", code)
	}

	code, body := a.do(auth.RoleAnalyst, "GET", "/api/v1/rules/stats", "")
	if code != 200 || body["evaluations"] != float64(1) {
		t.Fatalf("stats: %d %v", code, body)
	}
	items := body["items"].([]any)
	first, second := items[0].(map[string]any), items[1].(map[string]any)
	if len(items) != 2 || first["name"] != "big" || first["hits"] != float64(1) || first["points"] != float64(90) ||
		first["by_decision"].(map[string]any)["decline"] != float64(1) || second["hits"] != float64(0) || second["enabled"] != false {
		t.Fatalf("items: %v", items)
	}

	if code, body := a.do(auth.RoleAdmin, "GET", "/api/v1/rules/stats?from=nope", ""); code != 422 || body["error"].(map[string]any)["field"] != "from" {
		t.Fatalf("bad from: %d %v", code, body)
	}
	if code, _ := a.do(auth.RoleService, "GET", "/api/v1/rules/stats", ""); code != 403 {
		t.Fatalf("service: %d", code)
	}
}

func TestSimulateOverHTTP(t *testing.T) {
	a := newAPI(t)
	_, big := a.do(auth.RoleAdmin, "POST", "/api/v1/rules", `{"name":"big","kind":"amount_above","params":{"min_amount":"1000","currency":"KZT"},"score":50}`)
	at := time.Date(2026, 12, 7, 6, 0, 0, 0, time.UTC)
	for _, amount := range []string{"5000", "500"} {
		if code, _ := a.do(auth.RoleService, "POST", "/api/v1/evaluations", `{"transaction_id":"`+uuid.NewString()+
			`","account_id":"`+uuid.NewString()+`","kind":"purchase","amount":"`+amount+`","currency":"KZT","merchant_name":"Magnum","occurred_at":"`+at.Format(time.RFC3339)+`"}`); code != 200 {
			t.Fatalf("evaluate: %d", code)
		}
	}
	window := `"from":"2026-12-06T00:00:00Z","to":"2026-12-08T00:00:00Z"`

	code, body := a.do(auth.RoleAnalyst, "POST", "/api/v1/rules/simulate", `{`+window+`,
		"changes":[{"op":"replace","rule_id":"`+big["id"].(string)+`","rule":{"name":"big","kind":"amount_above","params":{"min_amount":"100","currency":"KZT"},"score":50}}]}`)
	if code != 200 || body["evaluations"] != float64(2) {
		t.Fatalf("simulate: %d %v", code, body)
	}
	if b, af := body["before"].(map[string]any), body["after"].(map[string]any); b["review"] != float64(1) || af["review"] != float64(2) {
		t.Fatalf("before/after: %v", body)
	}
	tr := body["transitions"].([]any)
	changed := body["changed"].([]any)
	if len(tr) != 1 || tr[0].(map[string]any)["from"] != "approve" || len(changed) != 1 ||
		changed[0].(map[string]any)["amount"].(map[string]any)["amount"] != "500.00" {
		t.Fatalf("transitions/changed: %v %v", tr, changed)
	}
	if len(body["daily"].([]any)) != 2 || body["incomplete"].(map[string]any)["count"] != float64(0) {
		t.Fatalf("daily/incomplete: %v", body)
	}
	// The stored evaluation keeps its decision.
	if code, rs := a.do(auth.RoleAnalyst, "GET", "/api/v1/rules/stats?from=2026-12-06T00:00:00Z&to=2026-12-08T00:00:00Z", ""); code != 200 ||
		rs["items"].([]any)[0].(map[string]any)["hits"] != float64(1) {
		t.Fatalf("stats after simulate: %v", rs)
	}

	code, body = a.do(auth.RoleAdmin, "POST", "/api/v1/rules/simulate", `{`+window+`,
		"changes":[{"op":"add","rule":{"name":"burst","kind":"velocity","params":{"max_count":0,"window_minutes":10},"score":5}}]}`)
	if code != 422 || body["error"].(map[string]any)["field"] != "changes[0].rule.params.max_count" {
		t.Fatalf("invalid rule: %d %v", code, body)
	}
	code, body = a.do(auth.RoleAdmin, "POST", "/api/v1/rules/simulate", `{`+window+`,
		"changes":[{"op":"add","rule":{"name":"big","kind":"night_time","params":{"from_hour":0,"to_hour":6},"score":5}}]}`)
	if code != 409 || body["error"].(map[string]any)["code"] != "rule_name_taken" {
		t.Fatalf("taken name: %d %v", code, body)
	}
	if code, _ := a.do(auth.RoleService, "POST", "/api/v1/rules/simulate", `{`+window+`}`); code != 403 {
		t.Fatalf("service: %d", code)
	}
}
