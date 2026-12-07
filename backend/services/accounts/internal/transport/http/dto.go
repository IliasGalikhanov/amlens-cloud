package http

import (
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Requests.

type openAccountRequest struct {
	HolderName string `json:"holder_name"`
	HolderIIN  string `json:"holder_iin"`
	Currency   string `json:"currency"`
	DailyLimit string `json:"daily_limit"`
}

type blockAccountRequest struct {
	Reason string `json:"reason"`
}

type changeDailyLimitRequest struct {
	Amount string `json:"amount"`
}

// Responses.

type moneyResponse struct {
	Amount   string `json:"amount"`
	Currency string `json:"currency"`
}

type accountResponse struct {
	ID          string        `json:"id"`
	Number      string        `json:"number"`
	HolderName  string        `json:"holder_name"`
	HolderIIN   string        `json:"holder_iin"`
	Currency    string        `json:"currency"`
	Status      string        `json:"status"`
	BlockReason string        `json:"block_reason,omitempty"`
	DailyLimit  moneyResponse `json:"daily_limit"`
	CanTransact bool          `json:"can_transact"`
	CreatedAt   time.Time     `json:"created_at"`
	UpdatedAt   time.Time     `json:"updated_at"`
}

type accountListResponse struct {
	Items  []accountResponse `json:"items"`
	Limit  int               `json:"limit"`
	Offset int               `json:"offset"`
}

func toAccountResponse(a *domain.Account) accountResponse {
	return accountResponse{
		ID:          string(a.ID()),
		Number:      string(a.Number()),
		HolderName:  a.HolderName(),
		HolderIIN:   string(a.HolderIIN()),
		Currency:    string(a.Currency()),
		Status:      string(a.Status()),
		BlockReason: a.BlockReason(),
		DailyLimit:  moneyResponse{Amount: a.DailyLimit().Amount(), Currency: string(a.Currency())},
		CanTransact: a.CanTransact(),
		CreatedAt:   a.CreatedAt(),
		UpdatedAt:   a.UpdatedAt(),
	}
}
