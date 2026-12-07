// Package http is the HTTP transport of scoring-service.
package http

import (
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/app"
)

// Deps are what the router needs.
type Deps struct {
	Log     *slog.Logger
	Probes  *health.Registry
	Scoring *app.Service
	Tokens  *auth.Tokens
}

var (
	everyone   = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst, auth.RoleService}
	people     = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst}
	admins     = []auth.Role{auth.RoleAdmin}
	evaluators = []auth.Role{auth.RoleAdmin, auth.RoleService}
)

// NewRouter builds the service's HTTP handler.
func NewRouter(d Deps) http.Handler {
	h := &handlers{svc: d.Scoring, log: d.Log}
	need := d.Tokens.Require

	mux := http.NewServeMux()
	d.Probes.Register(mux)

	mux.HandleFunc("GET /api/v1/rules", need(h.listRules, people...))
	mux.HandleFunc("GET /api/v1/rules/{id}", need(h.getRule, people...))
	mux.HandleFunc("POST /api/v1/rules", need(h.createRule, admins...))
	mux.HandleFunc("PUT /api/v1/rules/{id}", need(h.updateRule, admins...))
	mux.HandleFunc("GET /api/v1/policy", need(h.policy, everyone...))

	mux.HandleFunc("POST /api/v1/evaluations", need(h.evaluate, evaluators...))
	mux.HandleFunc("GET /api/v1/evaluations/{transaction_id}", need(h.getEvaluation, everyone...))

	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "route not found")
	})

	return httpserver.Chain(mux,
		httpserver.RequestID,
		httpserver.AccessLog(d.Log),
		httpserver.Recover(d.Log),
	)
}
