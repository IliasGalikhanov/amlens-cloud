// Package http is the HTTP transport of accounts-service: it maps requests
// to use cases and use-case results to JSON. No business rules live here.
package http

import (
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
)

// NewRouter builds the service's HTTP handler.
func NewRouter(log *slog.Logger, probes *health.Registry, svc *app.Service) http.Handler {
	h := &handlers{svc: svc, log: log}
	mux := http.NewServeMux()
	probes.Register(mux)

	mux.HandleFunc("POST /api/v1/accounts", h.openAccount)
	mux.HandleFunc("GET /api/v1/accounts", h.listAccounts)
	mux.HandleFunc("GET /api/v1/accounts/{id}", h.getAccount)
	mux.HandleFunc("POST /api/v1/accounts/{id}/block", h.blockAccount)
	mux.HandleFunc("POST /api/v1/accounts/{id}/unblock", h.unblockAccount)
	mux.HandleFunc("POST /api/v1/accounts/{id}/close", h.closeAccount)
	mux.HandleFunc("PUT /api/v1/accounts/{id}/daily-limit", h.changeDailyLimit)

	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "route not found")
	})

	return httpserver.Chain(mux,
		httpserver.RequestID,
		httpserver.AccessLog(log),
		httpserver.Recover(log),
	)
}
