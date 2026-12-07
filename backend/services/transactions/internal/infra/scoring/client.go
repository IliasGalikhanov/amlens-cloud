// Package scoring asks scoring-service for a transaction's risk.
package scoring

import (
	"context"
	"fmt"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// Client implements domain.Scorer.
type Client struct {
	http *svcclient.Client
}

// New wraps a service client pointed at scoring-service.
func New(c *svcclient.Client) *Client { return &Client{http: c} }

type evaluateRequest struct {
	TransactionID         string `json:"transaction_id"`
	AccountID             string `json:"account_id"`
	Kind                  string `json:"kind"`
	Amount                string `json:"amount"`
	Currency              string `json:"currency"`
	MerchantName          string `json:"merchant_name,omitempty"`
	CounterpartyAccountID string `json:"counterparty_account_id,omitempty"`
	OccurredAt            string `json:"occurred_at"`
}

type evaluateResponse struct {
	Score    int    `json:"score"`
	Decision string `json:"decision"`
}

// Score posts the transaction to scoring-service. The call is keyed by the
// transaction id there, so the client's retries cannot double-count it.
func (c *Client) Score(ctx context.Context, t *domain.Transaction) (domain.RiskAssessment, error) {
	req := evaluateRequest{
		TransactionID:         string(t.ID()),
		AccountID:             string(t.AccountID()),
		Kind:                  string(t.Kind()),
		Amount:                t.Amount().Amount(),
		Currency:              string(t.Amount().Currency()),
		MerchantName:          t.MerchantName(),
		CounterpartyAccountID: string(t.CounterpartyID()),
		OccurredAt:            t.CreatedAt().Format("2006-01-02T15:04:05.999999Z07:00"),
	}
	var resp evaluateResponse
	if err := c.http.PostJSON(ctx, "/api/v1/evaluations", req, &resp); err != nil {
		return domain.RiskAssessment{}, fmt.Errorf("scoring-service: %w", err)
	}
	decision := domain.RiskDecision(resp.Decision)
	switch decision {
	case domain.RiskApprove, domain.RiskReview, domain.RiskDecline:
	default:
		return domain.RiskAssessment{}, fmt.Errorf("scoring-service returned decision %q", resp.Decision)
	}
	return domain.RiskAssessment{Score: resp.Score, Decision: decision}, nil
}
