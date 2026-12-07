package health

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func serve(t *testing.T, r *Registry, path string) *httptest.ResponseRecorder {
	t.Helper()
	mux := http.NewServeMux()
	r.Register(mux)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

func TestLivenessIgnoresChecks(t *testing.T) {
	r := NewRegistry(time.Second)
	r.Add("db", func(context.Context) error { return errors.New("down") })
	if rec := serve(t, r, "/healthz"); rec.Code != http.StatusOK {
		t.Fatalf("liveness = %d, want 200", rec.Code)
	}
}

func TestReadinessOK(t *testing.T) {
	r := NewRegistry(time.Second)
	r.Add("db", func(context.Context) error { return nil })
	if rec := serve(t, r, "/readyz"); rec.Code != http.StatusOK {
		t.Fatalf("readiness = %d, want 200", rec.Code)
	}
}

func TestReadinessFailsWhenDependencyDown(t *testing.T) {
	r := NewRegistry(time.Second)
	r.Add("db", func(context.Context) error { return nil })
	r.Add("scoring", func(context.Context) error { return errors.New("connection refused") })
	rec := serve(t, r, "/readyz")
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("readiness = %d, want 503", rec.Code)
	}
}

func TestReadinessRespectsTimeout(t *testing.T) {
	r := NewRegistry(20 * time.Millisecond)
	r.Add("slow", func(ctx context.Context) error {
		<-ctx.Done()
		return ctx.Err()
	})
	if rec := serve(t, r, "/readyz"); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("readiness = %d, want 503", rec.Code)
	}
}
