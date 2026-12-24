package antifraud

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

func newClient(t *testing.T, handler http.HandlerFunc) (*Client, *int) {
	t.Helper()
	logins := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/auth/login" {
			logins++
			_, _ = w.Write([]byte(`{"access_token":"tok","expires_in":3600}`))
			return
		}
		if r.Header.Get("Authorization") != "Bearer tok" {
			t.Errorf("no token on %s", r.URL.Path)
		}
		handler(w, r)
	}))
	t.Cleanup(srv.Close)
	c := svcclient.New(srv.URL, NewLogin(srv.URL, "a@b.kz", "p", time.Second), time.Second, svcclient.WithRetries(0, 0))
	return New(c, c, 500000000), &logins
}

func TestSubmitMapsDecisions(t *testing.T) {
	answer := ""
	c, logins := newClient(t, func(w http.ResponseWriter, r *http.Request) {
		var body map[string]string
		_ = json.NewDecoder(r.Body).Decode(&body)
		if r.Header.Get("Idempotency-Key") != "pay-1" || body["amount"] != "50.00" || body["counterparty_account_id"] != "acc-2" {
			t.Errorf("request: %v %v", r.Header, body)
		}
		_, _ = w.Write([]byte(answer))
	})
	p := &domain.Payment{ID: "pay-1", Kind: domain.KindTransfer, Amount: 5000,
		From: domain.Party{AccountID: "acc-1"}, To: domain.Party{AccountID: "acc-2"}}
	for body, want := range map[string]domain.Verdict{
		`{"id":"t","status":"approved"}`:                                          {AntifraudID: "t", Status: domain.StatusCompleted},
		`{"id":"t","status":"review"}`:                                            {AntifraudID: "t", Status: domain.StatusReview},
		`{"id":"t","status":"declined","decline_reason":"daily_limit_exceeded"}`:  {AntifraudID: "t", Status: domain.StatusRejected, RejectCode: domain.RejectDailyLimit},
		`{"id":"t","status":"declined","decline_reason":"analyst: drop account"}`: {AntifraudID: "t", Status: domain.StatusRejected, RejectCode: domain.RejectSecurity},
	} {
		answer = body
		if got, err := c.Submit(context.Background(), p); err != nil || got != want {
			t.Errorf("%s: %+v %v", body, got, err)
		}
	}
	if *logins != 1 {
		t.Errorf("signed in %d times, want the token cached", *logins)
	}
	answer = `{"id":"t","status":"surprise"}`
	if _, err := c.Submit(context.Background(), p); !errors.Is(err, domain.ErrAntifraudUnavailable) {
		t.Errorf("unknown status: %v", err)
	}
}

// Only a definite refusal may release the customer's money.
func TestSubmitErrors(t *testing.T) {
	status := 0
	c, _ := newClient(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status) })
	for s, want := range map[int]error{
		422: domain.ErrAntifraudRefused, 400: domain.ErrAntifraudRefused,
		401: domain.ErrAntifraudUnavailable, 409: domain.ErrAntifraudUnavailable,
		429: domain.ErrAntifraudUnavailable, 500: domain.ErrAntifraudUnavailable, 503: domain.ErrAntifraudUnavailable,
	} {
		status = s
		if _, err := c.Submit(context.Background(), &domain.Payment{ID: "p"}); !errors.Is(err, want) {
			t.Errorf("%d: %v", s, err)
		}
	}
}
