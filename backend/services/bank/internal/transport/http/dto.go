package http

import (
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

type registerRequest struct {
	Phone    string `json:"phone"`
	FullName string `json:"full_name"`
	PIN      string `json:"pin"`
}

type loginRequest struct {
	Phone string `json:"phone"`
	PIN   string `json:"pin"`
}

type lookupRequest struct {
	Phone string `json:"phone"`
}

type transferRequest struct {
	Phone       string `json:"phone"`
	Amount      string `json:"amount"`
	Description string `json:"description"`
}

type purchaseRequest struct {
	MerchantName string `json:"merchant_name"`
	Amount       string `json:"amount"`
}

type customerResponse struct {
	ID            string `json:"id"`
	Phone         string `json:"phone"`
	FullName      string `json:"full_name"`
	AccountNumber string `json:"account_number"`
	Currency      string `json:"currency"`
	Balance       string `json:"balance"`
	Held          string `json:"held"`
	Available     string `json:"available"`
}

func toCustomerResponse(c *domain.Customer) customerResponse {
	return customerResponse{
		ID: string(c.ID), Phone: string(c.Phone), FullName: c.FullName, AccountNumber: c.AccountNumber,
		Currency: domain.Currency, Balance: c.Balance.String(), Held: c.Held.String(), Available: c.Available().String(),
	}
}

type sessionResponse struct {
	AccessToken string           `json:"access_token"`
	TokenType   string           `json:"token_type"`
	ExpiresIn   int              `json:"expires_in"`
	Customer    customerResponse `json:"customer"`
}

type recipientResponse struct {
	Phone string `json:"phone"`
	Name  string `json:"name"`
}

type paymentResponse struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"`
	Direction   string    `json:"direction"` // in or out, for the caller
	Title       string    `json:"title"`     // the other person or the merchant
	Amount      string    `json:"amount"`
	Currency    string    `json:"currency"`
	Description string    `json:"description,omitempty"`
	Status      string    `json:"status"`
	RejectCode  string    `json:"reject_code,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type paymentListResponse struct {
	Items []paymentResponse `json:"items"`
}

func toPaymentResponse(p *domain.Payment, customerID string) paymentResponse {
	direction, title := "out", p.To.Name
	if p.Kind == domain.KindPurchase {
		title = p.MerchantName
	}
	if string(p.From.CustomerID) != customerID {
		direction, title = "in", p.From.Name
	}
	return paymentResponse{
		ID: string(p.ID), Kind: string(p.Kind), Direction: direction, Title: title,
		Amount: p.Amount.String(), Currency: domain.Currency, Description: p.Description,
		Status: string(p.Status), RejectCode: p.RejectCode, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}
}
