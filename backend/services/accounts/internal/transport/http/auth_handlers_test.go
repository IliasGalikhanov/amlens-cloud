package http_test

import (
	"net/http"
	"testing"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
)

func TestUserSignInFlow(t *testing.T) {
	a := newAPI(t)

	code, u := a.do("POST", "/api/v1/users", `{"email":"Analyst@Bank.kz","password":"long enough pw","role":"analyst"}`)
	if code != http.StatusCreated || u["email"] != "analyst@bank.kz" || u["password_hash"] != nil {
		t.Fatalf("create user: %d %v", code, u)
	}
	if code, got := a.do("POST", "/api/v1/users", `{"email":"analyst@bank.kz","password":"long enough pw","role":"analyst"}`); code != 409 || errorCode(got) != "email_taken" {
		t.Fatalf("duplicate: %d %v", code, got)
	}

	code, login := a.doAs("", "POST", "/api/v1/auth/login", `{"email":"analyst@bank.kz","password":"long enough pw"}`)
	if code != 200 || login["token_type"] != "Bearer" || login["expires_in"].(float64) < 3500 {
		t.Fatalf("login: %d %v", code, login)
	}
	token := login["access_token"].(string)

	code, me := a.doAs(token, "GET", "/api/v1/auth/me", "")
	if code != 200 || me["id"] != u["id"] || me["role"] != "analyst" {
		t.Fatalf("me: %d %v", code, me)
	}

	if code, got := a.doAs("", "POST", "/api/v1/auth/login", `{"email":"analyst@bank.kz","password":"wrong password"}`); code != 401 || errorCode(got) != "invalid_credentials" {
		t.Fatalf("wrong password: %d %v", code, got)
	}
}

func TestRolesProtectRoutes(t *testing.T) {
	a := newAPI(t)
	_, acc := a.do("POST", "/api/v1/accounts", openBody)
	id := acc["id"].(string)

	analyst := a.tokenFor("analyst-1", auth.RoleAnalyst)
	service := a.tokenFor("transactions-service", auth.RoleService)

	cases := []struct {
		name, token, method, path, body string
		want                            int
	}{
		{"no token", "", "GET", "/api/v1/accounts/" + id, "", 401},
		{"bad token", "garbage", "GET", "/api/v1/accounts/" + id, "", 401},
		{"analyst reads", analyst, "GET", "/api/v1/accounts/" + id, "", 200},
		{"service reads", service, "GET", "/api/v1/accounts/" + id, "", 200},
		{"analyst opens", analyst, "POST", "/api/v1/accounts", openBody, 403},
		{"analyst creates user", analyst, "POST", "/api/v1/users", `{}`, 403},
		{"analyst blocks", analyst, "POST", "/api/v1/accounts/" + id + "/block", `{"reason":"manual review"}`, 200},
		{"analyst unblocks", analyst, "POST", "/api/v1/accounts/" + id + "/unblock", "", 403},
		{"service has no profile", service, "GET", "/api/v1/auth/me", "", 403},
		{"admin sees monitoring", a.tokenFor("admin-1", auth.RoleAdmin), "GET", "/api/v1/monitoring/overview", "", 200},
		{"unknown range", a.tokenFor("admin-1", auth.RoleAdmin), "GET", "/api/v1/monitoring/overview?range=9y", "", 422},
		{"analyst has no monitoring", analyst, "GET", "/api/v1/monitoring/overview", "", 403},
		{"service has no monitoring", service, "GET", "/api/v1/monitoring/overview", "", 403},
		{"login is public", "", "POST", "/api/v1/auth/login", `{"email":"x@y.kz","password":"whatever pw"}`, 401},
	}
	for _, c := range cases {
		if code, body := a.doAs(c.token, c.method, c.path, c.body); code != c.want {
			t.Errorf("%s: got %d %v, want %d", c.name, code, body, c.want)
		}
	}
}
