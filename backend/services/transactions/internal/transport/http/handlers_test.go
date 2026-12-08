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

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/memory"
	txhttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/transport/http"
)

type api struct {
	t        *testing.T
	handler  http.Handler
	tokens   *auth.Tokens
	accounts *memory.Accounts
	scorer   *memory.Scorer
}

func newAPI(t *testing.T) *api {
	t.Helper()
	tokens, err := auth.NewTokens("test-secret-that-is-at-least-32-bytes-long", "antifraud", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	a := &api{t: t, tokens: tokens, accounts: memory.NewAccounts(), scorer: &memory.Scorer{}}
	repo := memory.New()
	a.handler = txhttp.NewRouter(txhttp.Deps{
		Log:          slog.New(slog.NewTextHandler(io.Discard, nil)),
		Probes:       health.NewRegistry(time.Second),
		Transactions: app.NewService(repo, a.accounts, a.scorer, time.UTC),
		Receipts: app.NewReceiptService(repo, memory.NewReceipts(), memory.Storage{},
			app.ReceiptConfig{UploadTTL: 15 * time.Minute, DownloadTTL: 5 * time.Minute}),
		Stats:  app.NewStatsService(repo, time.UTC),
		Tokens: tokens,
	})
	return a
}

func (a *api) token(subject string, role auth.Role) string {
	tok, _, _ := a.tokens.Issue(subject, role)
	return tok
}

func (a *api) account(limit string, active bool) string {
	m, _ := domain.ParseMoney(limit, domain.KZT)
	id := domain.NewID()
	a.accounts.Put(domain.AccountInfo{ID: id, Currency: domain.KZT, DailyLimit: m, CanTransact: active})
	return string(id)
}

func (a *api) do(token, method, path, body string, headers ...string) (*httptest.ResponseRecorder, map[string]any) {
	a.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	a.handler.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec, out
}

func purchaseBody(account, amount string) string {
	return `{"account_id":"` + account + `","kind":"purchase","amount":"` + amount + `","currency":"KZT","merchant_name":"Magnum"}`
}

func errorCode(body map[string]any) string {
	e, _ := body["error"].(map[string]any)
	code, _ := e["code"].(string)
	return code
}

func TestCreateReviewFlow(t *testing.T) {
	a := newAPI(t)
	gateway := a.token("payment-gateway", auth.RoleService)
	analyst := a.token("analyst-7", auth.RoleAnalyst)
	acc := a.account("100000", true)
	a.scorer.Fn = func(*domain.Transaction) (domain.RiskAssessment, error) {
		return domain.RiskAssessment{Score: 55, Decision: domain.RiskReview}, nil
	}

	rec, tx := a.do(gateway, "POST", "/api/v1/transactions", purchaseBody(acc, "1500"))
	if rec.Code != http.StatusCreated || tx["status"] != "review" || tx["risk_score"] != float64(55) ||
		tx["review_reason"] != "risk_score" || tx["merchant_name"] != "Magnum" {
		t.Fatalf("create: %d %v", rec.Code, tx)
	}
	id := tx["id"].(string)

	if rec, got := a.do(analyst, "GET", "/api/v1/transactions?account_id="+acc+"&status=review", ""); rec.Code != 200 ||
		len(got["items"].([]any)) != 1 {
		t.Fatalf("list: %d %v", rec.Code, got)
	}

	rec, got := a.do(analyst, "POST", "/api/v1/transactions/"+id+"/decline", `{"reason":"card testing pattern"}`)
	if rec.Code != 200 || got["status"] != "declined" || got["decided_by"] != "analyst-7" {
		t.Fatalf("decline: %d %v", rec.Code, got)
	}
	if rec, got := a.do(analyst, "POST", "/api/v1/transactions/"+id+"/approve", ""); rec.Code != 409 || errorCode(got) != "already_decided" {
		t.Fatalf("approve after decline: %d %v", rec.Code, got)
	}
}

func TestIdempotencyOverHTTP(t *testing.T) {
	a := newAPI(t)
	gateway := a.token("payment-gateway", auth.RoleService)
	acc := a.account("100000", true)

	first, tx := a.do(gateway, "POST", "/api/v1/transactions", purchaseBody(acc, "10"), "Idempotency-Key", "order-1")
	again, tx2 := a.do(gateway, "POST", "/api/v1/transactions", purchaseBody(acc, "10"), "Idempotency-Key", "order-1")
	if first.Code != 201 || again.Code != 200 || again.Header().Get("Idempotency-Replayed") != "true" || tx["id"] != tx2["id"] {
		t.Fatalf("replay: %d %d %v %v", first.Code, again.Code, tx["id"], tx2["id"])
	}
	if rec, got := a.do(gateway, "POST", "/api/v1/transactions", purchaseBody(acc, "11"), "Idempotency-Key", "order-1"); rec.Code != 409 ||
		errorCode(got) != "idempotency_conflict" {
		t.Fatalf("conflict: %d %v", rec.Code, got)
	}
}

func TestErrorsAndRoles(t *testing.T) {
	a := newAPI(t)
	admin := a.token("admin-1", auth.RoleAdmin)
	analyst := a.token("analyst-1", auth.RoleAnalyst)
	service := a.token("payment-gateway", auth.RoleService)
	acc := a.account("100", true)
	_, tx := a.do(admin, "POST", "/api/v1/transactions", purchaseBody(acc, "1"))
	id := tx["id"].(string)

	cases := []struct {
		name, token, method, path, body string
		status                          int
		code                            string
	}{
		{"no token", "", "GET", "/api/v1/transactions", "", 401, "unauthenticated"},
		{"analyst cannot create", analyst, "POST", "/api/v1/transactions", purchaseBody(acc, "1"), 403, "forbidden"},
		{"service cannot decide", service, "POST", "/api/v1/transactions/" + id + "/approve", "", 403, "forbidden"},
		{"unknown account", admin, "POST", "/api/v1/transactions", purchaseBody(string(domain.NewID()), "1"), 422, "validation_failed"},
		{"bad kind", admin, "POST", "/api/v1/transactions", `{"account_id":"` + acc + `","kind":"refund","amount":"1","currency":"KZT"}`, 422, "validation_failed"},
		{"unknown field", admin, "POST", "/api/v1/transactions", `{"amount_kzt":1}`, 400, "invalid_json"},
		{"missing", analyst, "GET", "/api/v1/transactions/" + string(domain.NewID()), "", 404, "transaction_not_found"},
		{"bad status filter", analyst, "GET", "/api/v1/transactions?status=done", "", 422, "validation_failed"},
	}
	for _, c := range cases {
		rec, body := a.do(c.token, c.method, c.path, c.body)
		if rec.Code != c.status || errorCode(body) != c.code {
			t.Errorf("%s: got %d %v, want %d %s", c.name, rec.Code, body, c.status, c.code)
		}
	}
}

func TestAccountsOutageIs503(t *testing.T) {
	a := newAPI(t)
	acc := a.account("100", true)
	a.accounts.Err = domain.ErrDirectoryUnavailable
	rec, body := a.do(a.token("gw", auth.RoleService), "POST", "/api/v1/transactions", purchaseBody(acc, "1"))
	if rec.Code != 503 || rec.Header().Get("Retry-After") != "1" || errorCode(body) != "dependency_unavailable" {
		t.Fatalf("got %d %v", rec.Code, body)
	}
}

func TestMetricsEndpoint(t *testing.T) {
	a := newAPI(t)
	gw := a.token("gw", auth.RoleService)
	a.do(gw, "POST", "/api/v1/transactions", purchaseBody(a.account("100", true), "1"))
	a.do(gw, "POST", "/api/v1/transactions", purchaseBody(a.account("100", false), "1"))

	rec, _ := a.do("", "GET", "/metrics", "")
	body := rec.Body.String()
	for _, want := range []string{
		`antifraud_transactions_total{reason="",service="transactions-service",status="approved"} 1`,
		`antifraud_transactions_total{reason="account_not_active",service="transactions-service",status="declined"} 1`,
		`http_requests_total{code="201",method="POST",route="/api/v1/transactions",service="transactions-service"} 2`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("missing %s", want)
		}
	}
}
