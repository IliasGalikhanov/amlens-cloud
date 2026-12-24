// Package http is the HTTP transport of accounts-service: it maps requests
// to use cases and use-case results to JSON. No business rules live here.
package http

import (
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/monitoring"
)

// Deps are what the router needs.
type Deps struct {
	Log      *slog.Logger
	Probes   *health.Registry
	Accounts *app.Service
	Auth     *app.AuthService
	Tokens   *auth.Tokens
	// Monitoring is optional: nil answers "disabled".
	Monitoring *monitoring.Service
	// Metrics is optional; tests may leave it nil.
	Metrics *metrics.Registry
}

// Who may call what.
var (
	// Reading accounts: people and services (transactions checks the account).
	readers = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst, auth.RoleService}
	// Blocking: analysts on review, scoring automatically on a fraud alert.
	blockers = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst, auth.RoleService}
	// Opening, unblocking, closing, limits and users: administrators only.
	admins = []auth.Role{auth.RoleAdmin}
	// Signed-in people.
	people = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst}
)

// NewRouter builds the service's HTTP handler.
func NewRouter(d Deps) http.Handler {
	m := d.Metrics
	if m == nil {
		m = metrics.New("accounts-service")
	}
	bm := newBusinessMetrics(m)
	acc := &handlers{svc: d.Accounts, log: d.Log, bm: bm}
	usr := &authHandlers{svc: d.Auth, log: d.Log, bm: bm}
	mon := &monitoringHandlers{svc: d.Monitoring}
	if mon.svc == nil {
		mon.svc = monitoring.NewService(monitoring.Config{}, d.Log)
	}
	need := d.Tokens.Require

	mux := http.NewServeMux()
	d.Probes.Register(mux)
	mux.Handle("GET /metrics", m.Handler())
	mux.HandleFunc("GET /openapi.yaml", serveOpenAPI)

	mux.HandleFunc("POST /api/v1/auth/login", usr.login)
	mux.HandleFunc("GET /api/v1/auth/me", need(usr.me, people...))
	mux.HandleFunc("POST /api/v1/users", need(usr.createUser, admins...))

	mux.HandleFunc("POST /api/v1/accounts", need(acc.openAccount, admins...))
	mux.HandleFunc("GET /api/v1/accounts", need(acc.listAccounts, readers...))
	mux.HandleFunc("GET /api/v1/accounts/{id}", need(acc.getAccount, readers...))
	mux.HandleFunc("POST /api/v1/accounts/{id}/block", need(acc.blockAccount, blockers...))
	mux.HandleFunc("POST /api/v1/accounts/{id}/unblock", need(acc.unblockAccount, admins...))
	mux.HandleFunc("POST /api/v1/accounts/{id}/close", need(acc.closeAccount, admins...))
	mux.HandleFunc("PUT /api/v1/accounts/{id}/daily-limit", need(acc.changeDailyLimit, admins...))

	// Infrastructure numbers, for administrators only.
	mux.HandleFunc("GET /api/v1/monitoring/overview", need(mon.overview, admins...))

	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "route not found")
	})

	return httpserver.Chain(mux,
		httpserver.RequestID,
		httpserver.AccessLog(d.Log),
		httpserver.Recover(d.Log),
		m.Middleware, // innermost: reads the route the mux matched
	)
}
