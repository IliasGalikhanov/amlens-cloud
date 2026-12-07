package app

import (
	"context"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// ChangeDailyLimit sets a new daily limit. The amount is in the account
// currency, so the client sends only the number.
func (s *Service) ChangeDailyLimit(ctx context.Context, id, amount string) (*domain.Account, error) {
	return s.update(ctx, id, func(a *domain.Account) error {
		limit, err := domain.ParseMoney(amount, a.Currency())
		if err != nil {
			return err
		}
		return a.ChangeDailyLimit(limit, s.now())
	})
}
