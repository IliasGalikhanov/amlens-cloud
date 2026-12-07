package accounts_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/accounts"
)

const accountID = "a2edcf63-b960-4b1f-a888-c5329a0539e0"

func newClient(t *testing.T, h http.HandlerFunc) *accounts.Client {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	tokens, _ := auth.NewTokens("test-secret-that-is-at-least-32-bytes-long", "antifraud", time.Hour)
	return accounts.New(svcclient.New(srv.URL, auth.NewServiceToken(tokens, "transactions-service"), time.Second,
		svcclient.WithRetries(1, time.Millisecond)))
}

func TestGetAccountMapsResponse(t *testing.T) {
	c := newClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/accounts/"+accountID || r.Header.Get("Authorization") == "" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_, _ = w.Write([]byte(`{"id":"` + accountID + `","currency":"KZT","status":"active","can_transact":true,
			"daily_limit":{"amount":"500000.00","currency":"KZT"}}`))
	})
	info, err := c.GetAccount(context.Background(), accountID)
	if err != nil || !info.CanTransact || info.Currency != domain.KZT || info.DailyLimit.Minor() != 50_000_000 {
		t.Fatalf("%v %+v", err, info)
	}
}

func TestGetAccountNotFoundAndOutage(t *testing.T) {
	missing := newClient(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	})
	if _, err := missing.GetAccount(context.Background(), accountID); !errors.Is(err, domain.ErrAccountNotFound) {
		t.Fatalf("404: %v", err)
	}

	down := newClient(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	})
	if _, err := down.GetAccount(context.Background(), accountID); !errors.Is(err, accounts.ErrUnavailable) {
		t.Fatalf("503: %v", err)
	}

	// A 401 means our token is wrong: a configuration bug, not "not found".
	forbidden := newClient(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	})
	if _, err := forbidden.GetAccount(context.Background(), accountID); !errors.Is(err, accounts.ErrUnavailable) {
		t.Fatalf("401: %v", err)
	}
}
