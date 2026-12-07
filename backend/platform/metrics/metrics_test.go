package metrics

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func scrape(t *testing.T, r *Registry) string {
	t.Helper()
	rec := httptest.NewRecorder()
	r.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	b, _ := io.ReadAll(rec.Body)
	return string(b)
}

func TestHTTPMetricsUseRoutePattern(t *testing.T) {
	r := New("accounts-service")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/accounts/{id}", func(w http.ResponseWriter, _ *http.Request) {})
	mux.HandleFunc("POST /api/v1/boom", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(500) })
	mux.HandleFunc("/", http.NotFound)
	mux.HandleFunc("GET /healthz", func(http.ResponseWriter, *http.Request) {})
	h := r.Middleware(mux)

	for _, path := range []string{"/api/v1/accounts/a1", "/api/v1/accounts/a2", "/healthz", "/nope"} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, path, nil))
	}
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/api/v1/boom", nil))

	out := scrape(t, r)
	for _, want := range []string{
		`http_requests_total{code="200",method="GET",route="/api/v1/accounts/{id}",service="accounts-service"} 2`,
		`http_requests_total{code="500",method="POST",route="/api/v1/boom",service="accounts-service"} 1`,
		`http_requests_total{code="404",method="GET",route="unmatched",service="accounts-service"} 1`,
		`http_request_duration_seconds_bucket{method="GET",route="/api/v1/accounts/{id}",service="accounts-service",le="0.005"}`,
		`go_goroutines{service="accounts-service"}`,
	} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %s", want)
		}
	}
	if strings.Contains(out, "/healthz") || strings.Contains(out, "a1") {
		t.Error("probes or raw ids leaked into labels")
	}
}

func TestOutboundAndBusinessMetrics(t *testing.T) {
	r := New("transactions-service")
	r.ObserveOutbound("accounts-service", 200, nil, 10*time.Millisecond)
	r.ObserveOutbound("accounts-service", 503, errors.New("x"), time.Millisecond)
	r.ObserveOutbound("scoring-service", 0, errors.New("refused"), time.Millisecond)
	decisions := r.CounterVec("antifraud_transactions_total", "Decisions.", "status", "reason")
	decisions.WithLabelValues("declined", "daily_limit_exceeded").Inc()

	out := scrape(t, r)
	for _, want := range []string{
		`outbound_requests_total{outcome="ok",service="transactions-service",target="accounts-service"} 1`,
		`outbound_requests_total{outcome="server_error",service="transactions-service",target="accounts-service"} 1`,
		`outbound_requests_total{outcome="network_error",service="transactions-service",target="scoring-service"} 1`,
		`antifraud_transactions_total{reason="daily_limit_exceeded",service="transactions-service",status="declined"} 1`,
	} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %s", want)
		}
	}
}
