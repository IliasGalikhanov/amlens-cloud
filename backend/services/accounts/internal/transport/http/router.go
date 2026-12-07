// Package http is the HTTP transport of accounts-service: it maps requests
// to use cases and use-case results to JSON. No business rules live here.
package http

import (
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
)

// NewRouter builds the service's HTTP handler.
func NewRouter(log *slog.Logger, probes *health.Registry) http.Handler {
	mux := http.NewServeMux()
	probes.Register(mux)

	// Business routes (/api/v1/accounts ...) are added in the Accounts feature.

	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "route not found")
	})

	return httpserver.Chain(mux,
		httpserver.RequestID,
		httpserver.AccessLog(log),
		httpserver.Recover(log),
	)
}
