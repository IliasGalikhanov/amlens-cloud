package scoring_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/scoring"
)

func newClient(t *testing.T, h http.HandlerFunc) *scoring.Client {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	tokens, _ := auth.NewTokens("test-secret-that-is-at-least-32-bytes-long", "antifraud", time.Hour)
	return scoring.New(svcclient.New(srv.URL, auth.NewServiceToken(tokens, "transactions-service"), time.Second,
		svcclient.WithRetries(0, time.Millisecond)))
}

func purchase(t *testing.T) *domain.Transaction {
	t.Helper()
	m, _ := domain.ParseMoney("1500.5", domain.KZT)
	tx, err := domain.New(domain.NewParams{ID: domain.NewID(), AccountID: domain.NewID(), Kind: domain.KindPurchase,
		Amount: m, MerchantName: "Royal Casino", Now: time.Date(2026, 12, 7, 10, 0, 0, 123000, time.UTC)})
	if err != nil {
		t.Fatal(err)
	}
	return tx
}

func TestScoreSendsTransactionAndMapsDecision(t *testing.T) {
	tx := purchase(t)
	c := newClient(t, func(w http.ResponseWriter, r *http.Request) {
		var body map[string]string
		_ = json.NewDecoder(r.Body).Decode(&body)
		if r.URL.Path != "/api/v1/evaluations" || body["transaction_id"] != string(tx.ID()) ||
			body["amount"] != "1500.50" || body["merchant_name"] != "Royal Casino" ||
			body["occurred_at"] != "2026-12-07T10:00:00.000123Z" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_, _ = w.Write([]byte(`{"score":60,"decision":"review","hits":[]}`))
	})
	got, err := c.Score(context.Background(), tx)
	if err != nil || got.Score != 60 || got.Decision != domain.RiskReview {
		t.Fatalf("%v %+v", err, got)
	}
}

func TestScoreRejectsUnknownDecisionAndErrors(t *testing.T) {
	odd := newClient(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"score":10,"decision":"maybe"}`))
	})
	if _, err := odd.Score(context.Background(), purchase(t)); err == nil {
		t.Fatal("unknown decision accepted")
	}
	down := newClient(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusServiceUnavailable) })
	if _, err := down.Score(context.Background(), purchase(t)); err == nil {
		t.Fatal("outage not reported")
	}
}
