// Package memory is an in-memory Repository for tests. It follows the same
// contract as the PostgreSQL adapter, including the copy-on-update rule:
// a failed change leaves the stored account untouched.
package memory

import (
	"context"
	"sort"
	"sync"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Repository keeps accounts in a map.
type Repository struct {
	mu       sync.Mutex
	accounts map[domain.ID]domain.Account
}

// New returns an empty repository.
func New() *Repository { return &Repository{accounts: map[domain.ID]domain.Account{}} }

func (r *Repository) Create(_ context.Context, a *domain.Account) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, existing := range r.accounts {
		if existing.Number() == a.Number() {
			return domain.ErrNumberTaken
		}
	}
	r.accounts[a.ID()] = *a
	return nil
}

func (r *Repository) Get(_ context.Context, id domain.ID) (*domain.Account, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	a, ok := r.accounts[id]
	if !ok {
		return nil, domain.ErrNotFound
	}
	return &a, nil
}

func (r *Repository) List(_ context.Context, f domain.ListFilter) ([]*domain.Account, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []*domain.Account
	for _, a := range r.accounts {
		if f.Status != "" && a.Status() != f.Status {
			continue
		}
		if f.HolderIIN != "" && a.HolderIIN() != f.HolderIIN {
			continue
		}
		out = append(out, &a)
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].CreatedAt().Equal(out[j].CreatedAt()) {
			return out[i].CreatedAt().After(out[j].CreatedAt())
		}
		return out[i].ID() > out[j].ID()
	})
	if f.Offset >= len(out) {
		return []*domain.Account{}, nil
	}
	out = out[f.Offset:]
	if f.Limit > 0 && len(out) > f.Limit {
		out = out[:f.Limit]
	}
	return out, nil
}

func (r *Repository) Update(_ context.Context, id domain.ID, change func(*domain.Account) error) (*domain.Account, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	a, ok := r.accounts[id]
	if !ok {
		return nil, domain.ErrNotFound
	}
	if err := change(&a); err != nil {
		return nil, err
	}
	r.accounts[id] = a
	return &a, nil
}
