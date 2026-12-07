// Package metrics exposes Prometheus metrics at /metrics.
//
// Every series carries service="<name>". HTTP metrics use the route
// pattern (GET /api/v1/accounts/{id}), never the raw path, so ids do not
// create a new series per request. These feed the Yandex Monitoring
// dashboard: RPS, 5xx rate, latency, calls between services, DB pool.
package metrics

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

var latencyBuckets = []float64{.005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5}

// Registry holds one service's metrics.
type Registry struct {
	reg      *prometheus.Registry
	wrapped  prometheus.Registerer
	requests *prometheus.CounterVec
	duration *prometheus.HistogramVec
	inFlight prometheus.Gauge
	outbound *prometheus.CounterVec
	outDur   *prometheus.HistogramVec
}

// New creates the registry with Go runtime and process metrics.
func New(service string) *Registry {
	reg := prometheus.NewRegistry()
	wrapped := prometheus.WrapRegistererWith(prometheus.Labels{"service": service}, reg)
	wrapped.MustRegister(collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}))

	r := &Registry{reg: reg, wrapped: wrapped}
	r.requests = r.CounterVec("http_requests_total", "HTTP requests by route and status code.", "method", "route", "code")
	r.duration = r.HistogramVec("http_request_duration_seconds", "HTTP request latency.", "method", "route")
	r.inFlight = prometheus.NewGauge(prometheus.GaugeOpts{Name: "http_requests_in_flight", Help: "Requests being served."})
	wrapped.MustRegister(r.inFlight)
	r.outbound = r.CounterVec("outbound_requests_total", "Calls to other services by outcome (ok, client_error, server_error, network_error).", "target", "outcome")
	r.outDur = r.HistogramVec("outbound_request_duration_seconds", "Latency of calls to other services.", "target")
	return r
}

// CounterVec registers a counter with labels; used for business metrics.
func (r *Registry) CounterVec(name, help string, labels ...string) *prometheus.CounterVec {
	c := prometheus.NewCounterVec(prometheus.CounterOpts{Name: name, Help: help}, labels)
	r.wrapped.MustRegister(c)
	return c
}

// HistogramVec registers a latency histogram with labels.
func (r *Registry) HistogramVec(name, help string, labels ...string) *prometheus.HistogramVec {
	h := prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: name, Help: help, Buckets: latencyBuckets}, labels)
	r.wrapped.MustRegister(h)
	return h
}

// Handler serves the metrics in the Prometheus text format.
func (r *Registry) Handler() http.Handler {
	return promhttp.HandlerFor(r.reg, promhttp.HandlerOpts{Registry: r.reg})
}

// skip lists paths that are not traffic: probes and scraping itself.
var skip = map[string]bool{"/healthz": true, "/readyz": true, "/metrics": true}

// Middleware records every request. It must sit directly in front of the
// ServeMux: the mux writes the matched pattern into this same request.
func (r *Registry) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if skip[req.URL.Path] {
			next.ServeHTTP(w, req)
			return
		}
		start := time.Now()
		r.inFlight.Inc()
		defer r.inFlight.Dec()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, req)

		route := routeOf(req.Pattern)
		r.requests.WithLabelValues(req.Method, route, strconv.Itoa(sw.status)).Inc()
		r.duration.WithLabelValues(req.Method, route).Observe(time.Since(start).Seconds())
	})
}

// routeOf turns "GET /api/v1/accounts/{id}" into "/api/v1/accounts/{id}";
// the catch-all "/" (404) becomes "unmatched".
func routeOf(pattern string) string {
	if _, path, ok := strings.Cut(pattern, " "); ok {
		pattern = path
	}
	if pattern == "" || pattern == "/" {
		return "unmatched"
	}
	return pattern
}

// ObserveOutbound records one call to another service.
func (r *Registry) ObserveOutbound(target string, status int, err error, d time.Duration) {
	outcome := "ok"
	switch {
	case err != nil && status == 0:
		outcome = "network_error"
	case status >= 500:
		outcome = "server_error"
	case status >= 400:
		outcome = "client_error"
	}
	r.outbound.WithLabelValues(target, outcome).Inc()
	r.outDur.WithLabelValues(target).Observe(d.Seconds())
}

// WatchPool exports connection pool gauges: acquired near max means the
// pod waits for the database.
func (r *Registry) WatchPool(pool *pgxpool.Pool) {
	gauge := func(state string, f func(*pgxpool.Stat) int32) {
		r.wrapped.MustRegister(prometheus.NewGaugeFunc(prometheus.GaugeOpts{
			Name: "db_pool_connections", Help: "PostgreSQL pool connections by state.",
			ConstLabels: prometheus.Labels{"state": state},
		}, func() float64 { return float64(f(pool.Stat())) }))
	}
	gauge("acquired", (*pgxpool.Stat).AcquiredConns)
	gauge("idle", (*pgxpool.Stat).IdleConns)
	gauge("total", (*pgxpool.Stat).TotalConns)
	gauge("max", (*pgxpool.Stat).MaxConns)
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
