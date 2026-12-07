package app

import (
	"context"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// Page size bounds for listing.
const (
	DefaultPageSize = 50
	MaxPageSize     = 200
)

// GetTransaction returns one transaction.
func (s *Service) GetTransaction(ctx context.Context, id string) (*domain.Transaction, error) {
	txID, err := domain.ParseID(id, "id")
	if err != nil {
		return nil, domain.ErrNotFound
	}
	return s.repo.Get(ctx, txID)
}

// ListInput filters the list. Empty strings mean no filter.
type ListInput struct {
	AccountID string
	Status    string
	Limit     int
	Offset    int
}

// ListTransactions returns transactions newest first.
func (s *Service) ListTransactions(ctx context.Context, in ListInput) ([]*domain.Transaction, error) {
	f := domain.ListFilter{Limit: in.Limit, Offset: in.Offset}
	if in.AccountID != "" {
		id, err := domain.ParseID(in.AccountID, "account_id")
		if err != nil {
			return nil, err
		}
		f.AccountID = id
	}
	if in.Status != "" {
		st, err := domain.ParseStatus(in.Status)
		if err != nil {
			return nil, err
		}
		f.Status = st
	}
	if f.Limit <= 0 {
		f.Limit = DefaultPageSize
	}
	f.Limit = min(f.Limit, MaxPageSize)
	if f.Offset < 0 {
		return nil, domain.Invalid("offset", "must not be negative")
	}
	return s.repo.List(ctx, f)
}
