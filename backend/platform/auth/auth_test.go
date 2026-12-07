package auth

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const secret = "test-secret-that-is-at-least-32-bytes-long"

func newTokens(t *testing.T) *Tokens {
	t.Helper()
	tk, err := NewTokens(secret, "antifraud", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return tk
}

func TestNewTokensRejectsWeakSecret(t *testing.T) {
	if _, err := NewTokens("short", "antifraud", time.Hour); err == nil {
		t.Fatal("short secret accepted")
	}
}

func TestIssueAndVerify(t *testing.T) {
	tk := newTokens(t)
	token, exp, err := tk.Issue("user-1", RoleAnalyst)
	if err != nil {
		t.Fatal(err)
	}
	if time.Until(exp) < 59*time.Minute {
		t.Fatalf("expiry %s", exp)
	}
	p, err := tk.Verify(token)
	if err != nil || p.Subject != "user-1" || p.Role != RoleAnalyst {
		t.Fatalf("verify: %+v %v", p, err)
	}
}

func TestVerifyRejects(t *testing.T) {
	tk := newTokens(t)
	good, _, _ := tk.Issue("user-1", RoleAdmin)

	expired := newTokens(t)
	expired.now = func() time.Time { return time.Now().Add(-2 * time.Hour) }
	old, _, _ := expired.Issue("user-1", RoleAdmin)

	otherIssuer, _ := NewTokens(secret, "someone-else", time.Hour)
	foreign, _, _ := otherIssuer.Issue("user-1", RoleAdmin)

	otherSecret, _ := NewTokens(strings.Repeat("x", 40), "antifraud", time.Hour)
	forged, _, _ := otherSecret.Issue("user-1", RoleAdmin)

	none, _ := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{
		"iss": "antifraud", "sub": "user-1", "role": "admin", "exp": time.Now().Add(time.Hour).Unix(),
	}).SignedString(jwt.UnsafeAllowNoneSignatureType)

	badRole, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": "antifraud", "sub": "user-1", "role": "root", "exp": time.Now().Add(time.Hour).Unix(),
	}).SignedString([]byte(secret))

	cases := map[string]string{
		"expired": old, "issuer": foreign, "secret": forged, "alg none": none,
		"role": badRole, "tampered": good[:len(good)-2] + "xx", "garbage": "abc",
	}
	for name, token := range cases {
		if _, err := tk.Verify(token); err == nil {
			t.Errorf("%s token accepted", name)
		}
	}
}

func TestRequire(t *testing.T) {
	tk := newTokens(t)
	analyst, _, _ := tk.Issue("u-analyst", RoleAnalyst)
	admin, _, _ := tk.Issue("u-admin", RoleAdmin)

	var seen Principal
	h := tk.Require(func(w http.ResponseWriter, r *http.Request) {
		seen, _ = PrincipalFrom(r.Context())
	}, RoleAdmin)

	call := func(header string) int {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		if header != "" {
			req.Header.Set("Authorization", header)
		}
		rec := httptest.NewRecorder()
		h(rec, req)
		return rec.Code
	}

	if code := call(""); code != http.StatusUnauthorized {
		t.Errorf("no token: %d", code)
	}
	if code := call("Basic abc"); code != http.StatusUnauthorized {
		t.Errorf("basic auth: %d", code)
	}
	if code := call("Bearer bad"); code != http.StatusUnauthorized {
		t.Errorf("bad token: %d", code)
	}
	if code := call("Bearer " + analyst); code != http.StatusForbidden {
		t.Errorf("wrong role: %d", code)
	}
	if code := call("bearer " + admin); code != http.StatusOK || seen.Subject != "u-admin" {
		t.Errorf("admin: %d %+v", code, seen)
	}
}
