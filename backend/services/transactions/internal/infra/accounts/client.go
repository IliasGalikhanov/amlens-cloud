// Package accounts reads accounts from accounts-service over REST and maps
// its JSON to the domain.AccountInfo that transactions-service needs.
package accounts

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// ErrUnavailable means accounts-service could not answer.
var ErrUnavailable = domain.ErrDirectoryUnavailable

// Client implements domain.AccountDirectory.
type Client struct {
	http *svcclient.Client
}

// New wraps a service client pointed at accounts-service.
func New(c *svcclient.Client) *Client { return &Client{http: c} }

// accountJSON is the part of accounts-service's response used here.
type accountJSON struct {
	ID          string `json:"id"`
	Currency    string `json:"currency"`
	CanTransact bool   `json:"can_transact"`
	DailyLimit  struct {
		Amount string `json:"amount"`
	} `json:"daily_limit"`
}

func (c *Client) GetAccount(ctx context.Context, id domain.ID) (domain.AccountInfo, error) {
	var a accountJSON
	err := c.http.GetJSON(ctx, "/api/v1/accounts/"+url.PathEscape(string(id)), &a)
	var se *svcclient.StatusError
	switch {
	case errors.As(err, &se) && se.Status == http.StatusNotFound:
		return domain.AccountInfo{}, domain.ErrAccountNotFound
	case err != nil:
		return domain.AccountInfo{}, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}

	currency, err := domain.ParseCurrency(a.Currency)
	if err != nil {
		return domain.AccountInfo{}, fmt.Errorf("accounts-service returned currency %q", a.Currency)
	}
	limit, err := domain.ParseMoney(a.DailyLimit.Amount, currency)
	if err != nil {
		return domain.AccountInfo{}, fmt.Errorf("accounts-service returned daily limit %q", a.DailyLimit.Amount)
	}
	return domain.AccountInfo{ID: domain.ID(a.ID), Currency: currency, DailyLimit: limit, CanTransact: a.CanTransact}, nil
}
