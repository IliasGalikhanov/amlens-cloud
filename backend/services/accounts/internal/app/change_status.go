package app

import (
	"context"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// BlockAccount blocks an account with a reason.
func (s *Service) BlockAccount(ctx context.Context, id, reason string) (*domain.Account, error) {
	return s.update(ctx, id, func(a *domain.Account) error { return a.Block(reason, s.now()) })
}

// UnblockAccount returns a blocked account to active.
func (s *Service) UnblockAccount(ctx context.Context, id string) (*domain.Account, error) {
	return s.update(ctx, id, func(a *domain.Account) error { return a.Unblock(s.now()) })
}

// CloseAccount closes an account for good.
func (s *Service) CloseAccount(ctx context.Context, id string) (*domain.Account, error) {
	return s.update(ctx, id, func(a *domain.Account) error { return a.Close(s.now()) })
}

// update runs a change on one account inside the repository transaction.
func (s *Service) update(ctx context.Context, id string, change func(*domain.Account) error) (*domain.Account, error) {
	accID, err := domain.ParseID(id)
	if err != nil {
		return nil, domain.ErrNotFound
	}
	return s.repo.Update(ctx, accID, change)
}
