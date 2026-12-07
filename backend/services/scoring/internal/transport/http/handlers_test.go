package http_test

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/infra/memory"
	scoringhttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/transport/http"
)

type api struct {
	t       *testing.T
	handler http.Handler
	tokens  *auth.Tokens
}

func newAPI(t *testing.T) *api {
	t.Helper()
	tokens, _ := auth.NewTokens("test-secret-that-is-at-least-32-bytes-long", "antifraud", time.Hour)
	policy, _ := domain.NewPolicy(40, 80)
	return &api{t: t, tokens: tokens, handler: scoringhttp.NewRouter(scoringhttp.Deps{
		Log:     slog.New(slog.NewTextHandler(io.Discard, nil)),
		Probes:  health.NewRegistry(time.Second),
		Scoring: app.NewService(memory.NewRules(), memory.NewEvaluations(), policy, time.UTC),
		Tokens:  tokens,
	})}
}

func (a *api) do(role auth.Role, method, path, body string) (int, map[string]any) {
	a.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if role != "" {
		tok, _, _ := a.tokens.Issue("caller", role)
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	rec := httptest.NewRecorder()
	a.handler.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func TestRulesAndEvaluationOverHTTP(t *testing.T) {
	a := newAPI(t)
	code, rule := a.do(auth.RoleAdmin, "POST", "/api/v1/rules",
		`{"name":"High-risk merchant","kind":"merchant_keywords","params":{"keywords":["Casino"]},"score":60}`)
	if code != 201 || rule["enabled"] != true || rule["params"].(map[string]any)["keywords"].([]any)[0] != "casino" {
		t.Fatalf("create rule: %d %v", code, rule)
	}

	txID := uuid.NewString()
	body := `{"transaction_id":"` + txID + `","account_id":"` + uuid.NewString() +
		`","kind":"purchase","amount":"100","currency":"KZT","merchant_name":"Royal Casino","occurred_at":"2026-12-07T10:00:00Z"}`
	code, ev := a.do(auth.RoleService, "POST", "/api/v1/evaluations", body)
	if code != 200 || ev["decision"] != "review" || ev["score"] != float64(60) || len(ev["hits"].([]any)) != 1 {
		t.Fatalf("evaluate: %d %v", code, ev)
	}

	code, got := a.do(auth.RoleAnalyst, "GET", "/api/v1/evaluations/"+txID, "")
	hit := got["hits"].([]any)[0].(map[string]any)
	if code != 200 || hit["rule_name"] != "High-risk merchant" || hit["detail"] == "" {
		t.Fatalf("explain: %d %v", code, got)
	}

	if code, p := a.do(auth.RoleAnalyst, "GET", "/api/v1/policy", ""); code != 200 || p["review_at"] != float64(40) {
		t.Fatalf("policy: %d %v", code, p)
	}
}

func TestScoringErrorsAndRoles(t *testing.T) {
	a := newAPI(t)
	cases := []struct {
		name   string
		role   auth.Role
		method string
		path   string
		body   string
		status int
	}{
		{"no token", "", "GET", "/api/v1/rules", "", 401},
		{"analyst cannot create rule", auth.RoleAnalyst, "POST", "/api/v1/rules", `{}`, 403},
		{"analyst cannot evaluate", auth.RoleAnalyst, "POST", "/api/v1/evaluations", `{}`, 403},
		{"service cannot read rules", auth.RoleService, "GET", "/api/v1/rules", "", 403},
		{"bad params", auth.RoleAdmin, "POST", "/api/v1/rules", `{"name":"burst","kind":"velocity","params":{"max_count":0,"window_minutes":5},"score":10}`, 422},
		{"unknown kind", auth.RoleAdmin, "POST", "/api/v1/rules", `{"name":"magic","kind":"ml_model","params":{},"score":10}`, 422},
		{"missing rule", auth.RoleAdmin, "PUT", "/api/v1/rules/" + uuid.NewString(), `{"name":"night","kind":"night_time","params":{"from_hour":0,"to_hour":6},"score":10}`, 404},
		{"missing evaluation", auth.RoleAnalyst, "GET", "/api/v1/evaluations/" + uuid.NewString(), "", 404},
		{"bad evaluation", auth.RoleService, "POST", "/api/v1/evaluations", `{"transaction_id":"x"}`, 422},
	}
	for _, c := range cases {
		if code, body := a.do(c.role, c.method, c.path, c.body); code != c.status {
			t.Errorf("%s: got %d %v, want %d", c.name, code, body, c.status)
		}
	}
}
