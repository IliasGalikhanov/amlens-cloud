// Package http is the API of the mini-bank for its mobile app.
package http

import (
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/app"
)

// Deps are what the router needs.
type Deps struct {
	Log     *slog.Logger
	Probes  *health.Registry
	Bank    *app.Service
	Tokens  *auth.Tokens
	Metrics *metrics.Registry
}

// NewRouter builds the service's HTTP handler. Every route except sign-up
// and sign-in works on behalf of the customer in the token.
func NewRouter(d Deps) http.Handler {
	h := &handlers{svc: d.Bank, tokens: d.Tokens, log: d.Log}
	customer := func(next http.HandlerFunc) http.HandlerFunc { return d.Tokens.Require(next, auth.RoleCustomer) }

	mux := http.NewServeMux()
	d.Probes.Register(mux)
	mux.Handle("GET /metrics", d.Metrics.Handler())
	mux.HandleFunc("GET /openapi.yaml", serveOpenAPI)

	mux.HandleFunc("POST /api/v1/register", h.register)
	mux.HandleFunc("POST /api/v1/login", h.login)
	mux.HandleFunc("GET /api/v1/me", customer(h.me))
	mux.HandleFunc("POST /api/v1/recipients/lookup", customer(h.findRecipient))
	mux.HandleFunc("POST /api/v1/transfers", customer(h.transfer))
	mux.HandleFunc("POST /api/v1/purchases", customer(h.purchase))
	mux.HandleFunc("GET /api/v1/payments", customer(h.payments))
	mux.HandleFunc("GET /api/v1/payments/{id}", customer(h.payment))

	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "route not found")
	})

	return httpserver.Chain(mux,
		httpserver.RequestID,
		httpserver.AccessLog(d.Log),
		httpserver.Recover(d.Log),
		d.Metrics.Middleware, // innermost: reads the route the mux matched
	)
}
