// Package health serves the Kubernetes probes.
//
//	/healthz  liveness:  the process is alive. Never checks dependencies,
//	          otherwise a database outage would restart every pod.
//	/readyz   readiness: the pod can serve traffic. Runs every registered
//	          check (database, other services); on failure Kubernetes stops
//	          routing requests to the pod but does not kill it.
package health

import (
	"context"
	"net/http"
	"sync"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
)

// Check reports whether one dependency is usable.
type Check func(ctx context.Context) error

// Registry holds named readiness checks.
type Registry struct {
	timeout time.Duration
	mu      sync.RWMutex
	checks  map[string]Check
}

// NewRegistry creates a registry; each readiness request is bounded by timeout.
func NewRegistry(timeout time.Duration) *Registry {
	return &Registry{timeout: timeout, checks: map[string]Check{}}
}

// Add registers a readiness check, e.g. "postgres".
func (r *Registry) Add(name string, c Check) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.checks[name] = c
}

// Register mounts /healthz and /readyz on mux.
func (r *Registry) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /healthz", r.live)
	mux.HandleFunc("GET /readyz", r.ready)
}

type report struct {
	Status string            `json:"status"`
	Checks map[string]string `json:"checks,omitempty"`
}

func (r *Registry) live(w http.ResponseWriter, _ *http.Request) {
	httpx.WriteJSON(w, http.StatusOK, report{Status: "ok"})
}

func (r *Registry) ready(w http.ResponseWriter, req *http.Request) {
	ctx, cancel := context.WithTimeout(req.Context(), r.timeout)
	defer cancel()

	r.mu.RLock()
	checks := make(map[string]Check, len(r.checks))
	for name, c := range r.checks {
		checks[name] = c
	}
	r.mu.RUnlock()

	// Run checks in parallel so one slow dependency does not add up.
	var (
		wg      sync.WaitGroup
		mu      sync.Mutex
		results = make(map[string]string, len(checks))
		healthy = true
	)
	for name, c := range checks {
		wg.Add(1)
		go func() {
			defer wg.Done()
			status := "ok"
			if err := c(ctx); err != nil {
				status = err.Error()
			}
			mu.Lock()
			results[name] = status
			if status != "ok" {
				healthy = false
			}
			mu.Unlock()
		}()
	}
	wg.Wait()

	if !healthy {
		httpx.WriteJSON(w, http.StatusServiceUnavailable, report{Status: "unavailable", Checks: results})
		return
	}
	httpx.WriteJSON(w, http.StatusOK, report{Status: "ok", Checks: results})
}
