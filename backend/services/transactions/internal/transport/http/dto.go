package http

import (
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

type createRequest struct {
	AccountID             string `json:"account_id"`
	Kind                  string `json:"kind"`
	Amount                string `json:"amount"`
	Currency              string `json:"currency"`
	MerchantName          string `json:"merchant_name"`
	CounterpartyAccountID string `json:"counterparty_account_id"`
	Description           string `json:"description"`
}

type declineRequest struct {
	Reason string `json:"reason"`
}

type moneyResponse struct {
	Amount   string `json:"amount"`
	Currency string `json:"currency"`
}

type transactionResponse struct {
	ID                    string        `json:"id"`
	AccountID             string        `json:"account_id"`
	Kind                  string        `json:"kind"`
	Amount                moneyResponse `json:"amount"`
	MerchantName          string        `json:"merchant_name,omitempty"`
	CounterpartyAccountID string        `json:"counterparty_account_id,omitempty"`
	Description           string        `json:"description,omitempty"`
	Status                string        `json:"status"`
	DeclineReason         string        `json:"decline_reason,omitempty"`
	DecidedBy             string        `json:"decided_by,omitempty"`
	RiskScore             *int          `json:"risk_score,omitempty"`
	ReviewReason          string        `json:"review_reason,omitempty"`
	CreatedAt             time.Time     `json:"created_at"`
	UpdatedAt             time.Time     `json:"updated_at"`
}

type listResponse struct {
	Items  []transactionResponse `json:"items"`
	Limit  int                   `json:"limit"`
	Offset int                   `json:"offset"`
}

func toResponse(t *domain.Transaction) transactionResponse {
	var risk *int
	if score, scored := t.RiskScore(); scored {
		risk = &score
	}
	return transactionResponse{
		RiskScore:             risk,
		ReviewReason:          t.ReviewReason(),
		ID:                    string(t.ID()),
		AccountID:             string(t.AccountID()),
		Kind:                  string(t.Kind()),
		Amount:                moneyResponse{Amount: t.Amount().Amount(), Currency: string(t.Amount().Currency())},
		MerchantName:          t.MerchantName(),
		CounterpartyAccountID: string(t.CounterpartyID()),
		Description:           t.Description(),
		Status:                string(t.Status()),
		DeclineReason:         t.DeclineReason(),
		DecidedBy:             t.DecidedBy(),
		CreatedAt:             t.CreatedAt(),
		UpdatedAt:             t.UpdatedAt(),
	}
}
