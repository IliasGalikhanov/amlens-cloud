package svcclient

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
)

type staticToken string

func (s staticToken) Token() (string, error) { return string(s), nil }

func TestGetJSONSendsTokenAndRequestID(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok" || r.Header.Get(httpserver.RequestIDHeader) != "req-1" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(`{"name":"ok"}`))
	}))
	defer srv.Close()

	var out struct{ Name string }
	ctx := httpserver.WithRequestID(context.Background(), "req-1")
	if err := New(srv.URL, staticToken("tok"), time.Second).GetJSON(ctx, "/x", &out); err != nil || out.Name != "ok" {
		t.Fatalf("%v %+v", err, out)
	}
}

func TestGetJSONRetriesUnavailable(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if calls.Add(1) < 3 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		_, _ = w.Write([]byte(`{}`))
	}))
	defer srv.Close()

	c := New(srv.URL, staticToken("t"), time.Second, WithRetries(2, time.Millisecond))
	if err := c.GetJSON(context.Background(), "/", &struct{}{}); err != nil || calls.Load() != 3 {
		t.Fatalf("err=%v calls=%d", err, calls.Load())
	}
}

func TestGetJSONDoesNotRetryClientErrors(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"error":{"code":"account_not_found"}}`))
	}))
	defer srv.Close()

	err := New(srv.URL, staticToken("t"), time.Second, WithRetries(2, time.Millisecond)).
		GetJSON(context.Background(), "/", &struct{}{})
	var se *StatusError
	if !errors.As(err, &se) || se.Status != 404 || se.Code != "account_not_found" || calls.Load() != 1 {
		t.Fatalf("err=%v calls=%d", err, calls.Load())
	}
}

func TestGetJSONUnreachable(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	url := srv.URL
	srv.Close()

	err := New(url, staticToken("t"), time.Second, WithRetries(1, time.Millisecond)).
		GetJSON(context.Background(), "/", &struct{}{})
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("got %v", err)
	}
}
