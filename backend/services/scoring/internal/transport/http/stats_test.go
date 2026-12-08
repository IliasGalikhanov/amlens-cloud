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
