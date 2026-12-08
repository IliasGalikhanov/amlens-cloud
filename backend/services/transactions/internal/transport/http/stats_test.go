package http_test

import (
	"net/http"
	"testing"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

func TestStatsOverHTTP(t *testing.T) {
	a := newAPI(t)
	gateway := a.token("payment-gateway", auth.RoleService)
	analyst := a.token("analyst-7", auth.RoleAnalyst)
	acc := a.account("100000", true)
	a.scorer.Fn = func(*domain.Transaction) (domain.RiskAssessment, error) {
		return domain.RiskAssessment{Score: 55, Decision: domain.RiskReview}, nil
	}
	if rec, _ := a.do(gateway, "POST", "/api/v1/transactions", purchaseBody(acc, "1500")); rec.Code != http.StatusCreated {
		t.Fatalf("create: %d", rec.Code)
	}

	rec, sum := a.do(analyst, "GET", "/api/v1/stats/summary", "")
	if rec.Code != 200 {
		t.Fatalf("summary: %d %v", rec.Code, sum)
	}
	cur := sum["current"].(map[string]any)
	risk := cur["at_risk"].([]any)
	if cur["total"] != float64(1) || len(risk) != 1 || risk[0].(map[string]any)["amount"] != "1500.00" {
		t.Fatalf("current: %v", cur)
	}
	if prev := sum["previous"].(map[string]any); prev["total"] != float64(0) || len(prev["at_risk"].([]any)) != 0 {
		t.Fatalf("previous: %v", prev)
	}
	if w := sum["waiting"].(map[string]any); w["count"] != float64(1) || w["oldest_created_at"] == nil {
		t.Fatalf("waiting: %v", w)
	}

	rec, act := a.do(analyst, "GET", "/api/v1/stats/activity?bucket=day", "")
	if rec.Code != 200 || act["bucket"] != "day" || act["time_zone"] != "UTC" || len(act["items"].([]any)) != 2 {
		t.Fatalf("activity: %d %v", rec.Code, act)
	}
	rec, sc := a.do(analyst, "GET", "/api/v1/stats/scores?width=5", "")
	if rec.Code != 200 || len(sc["bins"].([]any)) != 20 || sc["unscored"] != float64(0) {
		t.Fatalf("scores: %d %v", rec.Code, sc)
	}
	rec, hm := a.do(analyst, "GET", "/api/v1/stats/heatmap", "")
	if rec.Code != 200 || len(hm["cells"].([]any)) != 168 {
		t.Fatalf("heatmap: %d", rec.Code)
	}
}

func TestStatsErrorsAndAccess(t *testing.T) {
	a := newAPI(t)
	admin := a.token("admin-1", auth.RoleAdmin)

	rec, body := a.do(admin, "GET", "/api/v1/stats/summary?from=2026-01-01T00:00:00Z&to=2026-12-01T00:00:00Z", "")
	if e := body["error"].(map[string]any); rec.Code != 422 || e["code"] != "validation_failed" || e["field"] != "to" {
		t.Fatalf("long window: %d %v", rec.Code, body)
	}
	if rec, body := a.do(admin, "GET", "/api/v1/stats/scores?width=7", ""); rec.Code != 422 || errorCode(body) != "validation_failed" {
		t.Fatalf("width: %d %v", rec.Code, body)
	}
	// Statistics are for people: a service token is refused.
	if rec, _ := a.do(a.token("payment-gateway", auth.RoleService), "GET", "/api/v1/stats/heatmap", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("service: %d", rec.Code)
	}
	if rec, _ := a.do("", "GET", "/api/v1/stats/activity", ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous: %d", rec.Code)
	}
}
