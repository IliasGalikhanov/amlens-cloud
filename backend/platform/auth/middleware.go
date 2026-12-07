package auth

import (
	"context"
	"net/http"
	"slices"
	"strings"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
)

type ctxKey struct{}

// WithPrincipal stores the caller in ctx.
func WithPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, ctxKey{}, p)
}

// PrincipalFrom returns the caller set by Require.
func PrincipalFrom(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(ctxKey{}).(Principal)
	return p, ok
}

// Require wraps a handler: the request needs a valid bearer token whose role
// is one of roles. Missing or bad token -> 401, wrong role -> 403.
func (t *Tokens) Require(next http.HandlerFunc, roles ...Role) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token, ok := bearer(r.Header.Get("Authorization"))
		if !ok {
			w.Header().Set("WWW-Authenticate", `Bearer`)
			httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "bearer token required")
			return
		}
		p, err := t.Verify(token)
		if err != nil {
			w.Header().Set("WWW-Authenticate", `Bearer error="invalid_token"`)
			httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", err.Error())
			return
		}
		if !slices.Contains(roles, p.Role) {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "role "+string(p.Role)+" may not do this")
			return
		}
		next(w, r.WithContext(WithPrincipal(r.Context(), p)))
	}
}

func bearer(header string) (string, bool) {
	scheme, token, ok := strings.Cut(header, " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") {
		return "", false
	}
	token = strings.TrimSpace(token)
	return token, token != ""
}
