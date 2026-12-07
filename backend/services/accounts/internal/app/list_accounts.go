package app

import (
	"context"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Page size bounds for listing.
const (
	DefaultPageSize = 50
	MaxPageSize     = 200
)

// ListAccountsInput filters the account list. Empty strings mean no filter.
type ListAccountsInput struct {
	Status    string
	HolderIIN string
	Limit     int
	Offset    int
}

// ListAccounts returns accounts newest first.
func (s *Service) ListAccounts(ctx context.Context, in ListAccountsInput) ([]*domain.Account, error) {
	f := domain.ListFilter{Limit: in.Limit, Offset: in.Offset}
	if in.Status != "" {
		st, err := domain.ParseStatus(in.Status)
		if err != nil {
			return nil, err
		}
		f.Status = st
	}
	if in.HolderIIN != "" {
		iin, err := domain.ParseIIN(in.HolderIIN)
		if err != nil {
			return nil, err
		}
		f.HolderIIN = iin
	}
	if f.Limit <= 0 {
		f.Limit = DefaultPageSize
	}
	if f.Limit > MaxPageSize {
		f.Limit = MaxPageSize
	}
	if f.Offset < 0 {
		return nil, &domain.ValidationError{Field: "offset", Reason: "must not be negative"}
	}
	return s.repo.List(ctx, f)
}
