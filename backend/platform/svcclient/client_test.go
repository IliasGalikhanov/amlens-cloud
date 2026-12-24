package svcclient

import (
	"context"
	"encoding/json"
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

func TestPostJSONSendsBodyAndRetries(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ ID string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		if calls.Add(1) == 1 {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		if r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/json" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_, _ = w.Write([]byte(`{"echo":"` + in.ID + `"}`))
	}))
	defer srv.Close()

	var out struct{ Echo string }
	err := New(srv.URL, staticToken("t"), time.Second, WithRetries(2, time.Millisecond)).
		PostJSON(context.Background(), "/", map[string]string{"id": "tx-1"}, &out)
	if err != nil || out.Echo != "tx-1" || calls.Load() != 2 {
		t.Fatalf("err=%v out=%+v calls=%d", err, out, calls.Load())
	}
}

func TestPostJSONKeyedSendsIdempotencyKey(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"key":"` + r.Header.Get("Idempotency-Key") + `"}`))
	}))
	defer srv.Close()

	var out struct{ Key string }
	err := New(srv.URL, staticToken("t"), time.Second).PostJSONKeyed(context.Background(), "/", "k-1", struct{}{}, &out)
	if err != nil || out.Key != "k-1" {
		t.Fatalf("err=%v out=%+v", err, out)
	}
}
