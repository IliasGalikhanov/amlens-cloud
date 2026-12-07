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

	"golang.org/x/crypto/bcrypt"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/memory"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/security"
	accountshttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/transport/http"
)

type api struct {
	t       *testing.T
	handler http.Handler
	tokens  *auth.Tokens
	token   string // sent by do; an admin token by default
}

func newAPI(t *testing.T) *api {
	t.Helper()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := auth.NewTokens("test-secret-that-is-at-least-32-bytes-long", "antifraud", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	authSvc, err := app.NewAuthService(memory.NewUsers(), security.NewBcrypt(bcrypt.MinCost), security.TokenIssuer{Tokens: tokens})
	if err != nil {
		t.Fatal(err)
	}
	a := &api{t: t, tokens: tokens, handler: accountshttp.NewRouter(accountshttp.Deps{
		Log:      log,
		Probes:   health.NewRegistry(time.Second),
		Accounts: app.NewService(memory.New()),
		Auth:     authSvc,
		Tokens:   tokens,
	})}
	a.token = a.tokenFor("admin-1", auth.RoleAdmin)
	return a
}

func (a *api) tokenFor(subject string, role auth.Role) string {
	a.t.Helper()
	token, _, err := a.tokens.Issue(subject, role)
	if err != nil {
		a.t.Fatal(err)
	}
	return token
}

func (a *api) do(method, path, body string) (int, map[string]any) {
	a.t.Helper()
	return a.doAs(a.token, method, path, body)
}

func (a *api) doAs(token, method, path, body string) (int, map[string]any) {
	a.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	a.handler.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

const openBody = `{"holder_name":"Aigerim Sadykova","holder_iin":"900101300017","currency":"KZT","daily_limit":"500000"}`

func errorCode(body map[string]any) string {
	e, _ := body["error"].(map[string]any)
	code, _ := e["code"].(string)
	return code
}

func TestAccountLifecycleOverHTTP(t *testing.T) {
	a := newAPI(t)

	code, acc := a.do("POST", "/api/v1/accounts", openBody)
	if code != http.StatusCreated {
		t.Fatalf("open: %d %v", code, acc)
	}
	id := acc["id"].(string)
	limit := acc["daily_limit"].(map[string]any)
	if acc["status"] != "active" || limit["amount"] != "500000.00" || acc["can_transact"] != true {
		t.Fatalf("open response: %v", acc)
	}

	if code, got := a.do("GET", "/api/v1/accounts/"+id, ""); code != 200 || got["number"] != acc["number"] {
		t.Fatalf("get: %d %v", code, got)
	}

	code, got := a.do("POST", "/api/v1/accounts/"+id+"/block", `{"reason":"velocity rule hit"}`)
	if code != 200 || got["status"] != "blocked" || got["can_transact"] != false {
		t.Fatalf("block: %d %v", code, got)
	}
	if code, got := a.do("POST", "/api/v1/accounts/"+id+"/block", `{"reason":"again"}`); code != 409 || errorCode(got) != "account_already_blocked" {
		t.Fatalf("double block: %d %v", code, got)
	}
	if code, _ := a.do("POST", "/api/v1/accounts/"+id+"/unblock", ""); code != 200 {
		t.Fatalf("unblock: %d", code)
	}
	if code, got := a.do("PUT", "/api/v1/accounts/"+id+"/daily-limit", `{"amount":"1000.5"}`); code != 200 ||
		got["daily_limit"].(map[string]any)["amount"] != "1000.50" {
		t.Fatalf("limit: %d %v", code, got)
	}
	if code, _ := a.do("POST", "/api/v1/accounts/"+id+"/close", ""); code != 200 {
		t.Fatalf("close: %d", code)
	}
	if code, got := a.do("POST", "/api/v1/accounts/"+id+"/unblock", ""); code != 409 || errorCode(got) != "account_closed" {
		t.Fatalf("unblock closed: %d %v", code, got)
	}
}

func TestValidationErrorsNameTheField(t *testing.T) {
	a := newAPI(t)
	code, got := a.do("POST", "/api/v1/accounts",
		`{"holder_name":"Aigerim","holder_iin":"900101300014","currency":"KZT","daily_limit":"1"}`)
	e := got["error"].(map[string]any)
	if code != http.StatusUnprocessableEntity || e["field"] != "holder_iin" {
		t.Fatalf("got %d %v", code, got)
	}
}

func TestBadRequests(t *testing.T) {
	a := newAPI(t)
	cases := []struct {
		method, path, body string
		status             int
		code               string
	}{
		{"POST", "/api/v1/accounts", `{"holder_name":`, 400, "invalid_json"},
		{"POST", "/api/v1/accounts", `{"unknown":1}`, 400, "invalid_json"},
		{"POST", "/api/v1/accounts", openBody + openBody, 400, "invalid_json"},
		{"POST", "/api/v1/accounts", `{"holder_name":"` + strings.Repeat("a", 70_000) + `"}`, 413, "body_too_large"},
		{"GET", "/api/v1/accounts/not-a-uuid", "", 404, "account_not_found"},
		{"GET", "/api/v1/accounts?limit=abc", "", 422, "validation_failed"},
		{"GET", "/api/v1/accounts?status=deleted", "", 422, "validation_failed"},
		{"DELETE", "/api/v1/accounts", "", 404, "not_found"},
		{"GET", "/api/v2/anything", "", 404, "not_found"},
	}
	for _, c := range cases {
		status, body := a.do(c.method, c.path, c.body)
		if status != c.status || (c.code != "" && errorCode(body) != c.code) {
			t.Errorf("%s %s: got %d %v, want %d %s", c.method, c.path[:min(len(c.path), 40)], status, body, c.status, c.code)
		}
	}
}

func TestListAccounts(t *testing.T) {
	a := newAPI(t)
	for range 3 {
		a.do("POST", "/api/v1/accounts", openBody)
	}
	code, got := a.do("GET", "/api/v1/accounts?limit=2&holder_iin=900101300017", "")
	items := got["items"].([]any)
	if code != 200 || len(items) != 2 || got["limit"] != float64(2) {
		t.Fatalf("list: %d %v", code, got)
	}
	_, got = a.do("GET", "/api/v1/accounts?status=blocked", "")
	if items := got["items"].([]any); len(items) != 0 {
		t.Fatalf("empty list must be [], got %v", got["items"])
	}
}
