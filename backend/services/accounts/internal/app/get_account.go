package app

import (
	"context"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// GetAccount returns one account by id.
func (s *Service) GetAccount(ctx context.Context, id string) (*domain.Account, error) {
	accID, err := domain.ParseID(id)
	if err != nil {
		// A malformed id cannot exist, so report it the same way as a missing one.
		return nil, domain.ErrNotFound
	}
	return s.repo.Get(ctx, accID)
}
