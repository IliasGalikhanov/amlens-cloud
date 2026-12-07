package app

import (
	"context"
	"errors"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// OpenAccountInput is the raw request to open an account.
type OpenAccountInput struct {
	HolderName string
	HolderIIN  string
	Currency   string
	DailyLimit string
}

// numberAttempts bounds retries on the very unlikely number collision.
const numberAttempts = 3

// OpenAccount opens a new active account.
func (s *Service) OpenAccount(ctx context.Context, in OpenAccountInput) (*domain.Account, error) {
	iin, err := domain.ParseIIN(in.HolderIIN)
	if err != nil {
		return nil, err
	}
	currency, err := domain.ParseCurrency(in.Currency)
	if err != nil {
		return nil, err
	}
	limit, err := domain.ParseMoney(in.DailyLimit, currency)
	if err != nil {
		return nil, fieldError(err, "daily_limit")
	}

	for attempt := 1; ; attempt++ {
		acc, err := domain.Open(domain.OpenParams{
			ID:         s.newID(),
			Number:     s.newNumber(),
			HolderName: in.HolderName,
			HolderIIN:  iin,
			DailyLimit: limit,
			Now:        s.now(),
		})
		if err != nil {
			return nil, err
		}
		err = s.repo.Create(ctx, acc)
		if errors.Is(err, domain.ErrNumberTaken) && attempt < numberAttempts {
			continue
		}
		if err != nil {
			return nil, err
		}
		return acc, nil
	}
}

// fieldError renames the field of a validation error, so the client sees
// the name it sent ("daily_limit") rather than a generic one ("amount").
func fieldError(err error, field string) error {
	var ve *domain.ValidationError
	if errors.As(err, &ve) {
		return &domain.ValidationError{Field: field, Reason: ve.Reason}
	}
	return err
}
