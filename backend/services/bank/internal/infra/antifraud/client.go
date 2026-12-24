// Package antifraud talks to the AMLens API: it opens accounts there and
// sends every payment to be checked.
package antifraud

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

// Client implements domain.Antifraud.
type Client struct {
	http *svcclient.Client
	// once does not retry: opening an account is not idempotent.
	once       *svcclient.Client
	dailyLimit domain.Money
}

// New creates a client. once must be configured without retries; dailyLimit
// is set on every account the bank opens.
func New(c, once *svcclient.Client, dailyLimit domain.Money) *Client {
	return &Client{http: c, once: once, dailyLimit: dailyLimit}
}

// OpenAccount registers the customer in accounts-service.
func (c *Client) OpenAccount(ctx context.Context, holderName, iin string) (string, string, error) {
	req := map[string]string{
		"holder_name": holderName, "holder_iin": iin,
		"currency": domain.Currency, "daily_limit": c.dailyLimit.String(),
	}
	var resp struct {
		ID     string `json:"id"`
		Number string `json:"number"`
	}
	if err := c.once.PostJSON(ctx, "/api/v1/accounts", req, &resp); err != nil {
		return "", "", wrap(err)
	}
	return resp.ID, resp.Number, nil
}

type transactionRequest struct {
	AccountID             string `json:"account_id"`
	Kind                  string `json:"kind"`
	Amount                string `json:"amount"`
	Currency              string `json:"currency"`
	MerchantName          string `json:"merchant_name,omitempty"`
	CounterpartyAccountID string `json:"counterparty_account_id,omitempty"`
	Description           string `json:"description,omitempty"`
}

type transactionResponse struct {
	ID            string `json:"id"`
	Status        string `json:"status"`
	DeclineReason string `json:"decline_reason"`
}

// Submit sends the payment to transactions-service, which scores it. The
// payment id is the idempotency key, so a repeat returns the same decision.
func (c *Client) Submit(ctx context.Context, p *domain.Payment) (domain.Verdict, error) {
	req := transactionRequest{
		AccountID: p.From.AccountID, Kind: string(p.Kind),
		Amount: p.Amount.String(), Currency: domain.Currency,
		MerchantName: p.MerchantName, CounterpartyAccountID: p.To.AccountID, Description: p.Description,
	}
	var resp transactionResponse
	if err := c.http.PostJSONKeyed(ctx, "/api/v1/transactions", string(p.ID), req, &resp); err != nil {
		return domain.Verdict{}, wrap(err)
	}
	return toVerdict(resp)
}

// Check reads the current decision.
func (c *Client) Check(ctx context.Context, antifraudID string) (domain.Verdict, error) {
	var resp transactionResponse
	if err := c.http.GetJSON(ctx, "/api/v1/transactions/"+antifraudID, &resp); err != nil {
		// Even a 404 here does not mean the payment was refused.
		return domain.Verdict{}, fmt.Errorf("%w: %v", domain.ErrAntifraudUnavailable, err)
	}
	return toVerdict(resp)
}

// wrap tells a definite refusal of the request from an unknown outcome.
// Anything unclear (network, 401, 429, 5xx) must not release the money.
func wrap(err error) error {
	var se *svcclient.StatusError
	if errors.As(err, &se) && (se.Status == http.StatusBadRequest || se.Status == http.StatusUnprocessableEntity) {
		return fmt.Errorf("%w: %v", domain.ErrAntifraudRefused, err)
	}
	return fmt.Errorf("%w: %v", domain.ErrAntifraudUnavailable, err)
}

func toVerdict(t transactionResponse) (domain.Verdict, error) {
	v := domain.Verdict{AntifraudID: t.ID}
	switch t.Status {
	case "approved":
		v.Status = domain.StatusCompleted
	case "review":
		v.Status = domain.StatusReview
	case "declined":
		v.Status = domain.StatusRejected
		v.RejectCode = rejectCode(t.DeclineReason)
	default:
		return domain.Verdict{}, fmt.Errorf("%w: unexpected status %q", domain.ErrAntifraudUnavailable, t.Status)
	}
	return v, nil
}

// rejectCode hides the risk score and the analyst's words from the customer.
func rejectCode(reason string) string {
	switch reason {
	case "account_not_active":
		return domain.RejectAccountBlocked
	case "counterparty_not_active":
		return domain.RejectRecipientUnavailable
	case "daily_limit_exceeded":
		return domain.RejectDailyLimit
	}
	return domain.RejectSecurity
}
