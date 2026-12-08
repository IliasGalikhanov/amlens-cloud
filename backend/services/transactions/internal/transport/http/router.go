// Package http is the HTTP transport of transactions-service.
package http

import (
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
)

// Deps are what the router needs.
type Deps struct {
	Log          *slog.Logger
	Probes       *health.Registry
	Transactions *app.Service
	Receipts     *app.ReceiptService
	Stats        *app.StatsService
	Tokens       *auth.Tokens
	// Metrics is optional; tests may leave it nil.
	Metrics *metrics.Registry
}

var (
	// Creating: a payment gateway or another service, or an admin by hand.
	creators = []auth.Role{auth.RoleAdmin, auth.RoleService}
	// Reading: everyone.
	readers = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst, auth.RoleService}
	// Manual decisions are made by people, recorded with their user id.
	reviewers = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst}
	// Only the OCR function (a service) reports what it read.
	ocr = []auth.Role{auth.RoleService}
	// Statistics are for the people behind the overview screens.
	people = []auth.Role{auth.RoleAdmin, auth.RoleAnalyst}
)

// NewRouter builds the service's HTTP handler.
func NewRouter(d Deps) http.Handler {
	m := d.Metrics
	if m == nil {
		m = metrics.New("transactions-service")
	}
	bm := newBusinessMetrics(m)
	h := &handlers{svc: d.Transactions, log: d.Log, bm: bm}
	rh := &receiptHandlers{svc: d.Receipts, log: d.Log, bm: bm}
	sh := &statsHandlers{svc: d.Stats, log: d.Log}
	need := d.Tokens.Require

	mux := http.NewServeMux()
	d.Probes.Register(mux)
	mux.Handle("GET /metrics", m.Handler())
	mux.HandleFunc("GET /openapi.yaml", serveOpenAPI)

	mux.HandleFunc("POST /api/v1/transactions", need(h.create, creators...))
	mux.HandleFunc("GET /api/v1/transactions", need(h.list, readers...))
	mux.HandleFunc("GET /api/v1/transactions/{id}", need(h.get, readers...))
	mux.HandleFunc("POST /api/v1/transactions/{id}/approve", need(h.approve, reviewers...))
	mux.HandleFunc("POST /api/v1/transactions/{id}/decline", need(h.decline, reviewers...))

	mux.HandleFunc("POST /api/v1/transactions/{id}/receipts", need(rh.requestUpload, readers...))
	mux.HandleFunc("GET /api/v1/transactions/{id}/receipt", need(rh.get, readers...))
	mux.HandleFunc("PUT /api/v1/receipts/{id}/result", need(rh.recordResult, ocr...))

	mux.HandleFunc("GET /api/v1/stats/summary", need(sh.summary, people...))
	mux.HandleFunc("GET /api/v1/stats/activity", need(sh.activity, people...))
	mux.HandleFunc("GET /api/v1/stats/scores", need(sh.scores, people...))
	mux.HandleFunc("GET /api/v1/stats/heatmap", need(sh.heatmap, people...))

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
