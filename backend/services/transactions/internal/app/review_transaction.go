package app

import (
	"context"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// ApproveTransaction is an analyst's decision to let the transaction through.
func (s *Service) ApproveTransaction(ctx context.Context, id, analystID string) (*domain.Transaction, error) {
	return s.update(ctx, id, func(t *domain.Transaction) error { return t.Approve(analystID, s.now()) })
}

// DeclineTransaction is an analyst's decision to reject the transaction.
func (s *Service) DeclineTransaction(ctx context.Context, id, analystID, reason string) (*domain.Transaction, error) {
	return s.update(ctx, id, func(t *domain.Transaction) error { return t.Decline(reason, analystID, s.now()) })
}

func (s *Service) update(ctx context.Context, id string, change func(*domain.Transaction) error) (*domain.Transaction, error) {
	txID, err := domain.ParseID(id, "id")
	if err != nil {
		return nil, domain.ErrNotFound
	}
	return s.repo.Update(ctx, txID, change)
}
