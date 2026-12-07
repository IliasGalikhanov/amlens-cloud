// Package memory has in-memory adapters for tests: a Repository that keeps
// the same contract as PostgreSQL and a fixed AccountDirectory.
package memory

import (
	"context"
	"sort"
	"sync"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// Repository keeps transactions in a map. One mutex plays the role of the
// per-account lock in PostgreSQL.
type Repository struct {
	mu  sync.Mutex
	txs map[domain.ID]domain.Transaction
}

// New returns an empty repository.
func New() *Repository { return &Repository{txs: map[domain.ID]domain.Transaction{}} }

func (r *Repository) Add(_ context.Context, t *domain.Transaction, day domain.DayRange, decide func(*domain.Transaction, int64)) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	var spent int64
	for _, x := range r.txs {
		if x.AccountID() != t.AccountID() {
			continue
		}
		if t.IdempotencyKey() != "" && x.IdempotencyKey() == t.IdempotencyKey() {
			return domain.ErrDuplicateKey
		}
		if x.Status() != domain.StatusDeclined && !x.CreatedAt().Before(day.From) && x.CreatedAt().Before(day.To) {
			spent += x.Amount().Minor()
		}
	}
	decide(t, spent)
	r.txs[t.ID()] = *t
	return nil
}

func (r *Repository) Get(_ context.Context, id domain.ID) (*domain.Transaction, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	t, ok := r.txs[id]
	if !ok {
		return nil, domain.ErrNotFound
	}
	return &t, nil
}

func (r *Repository) GetByIdempotencyKey(_ context.Context, accountID domain.ID, key string) (*domain.Transaction, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, t := range r.txs {
		if t.AccountID() == accountID && t.IdempotencyKey() == key {
			return &t, nil
		}
	}
	return nil, domain.ErrNotFound
}

func (r *Repository) List(_ context.Context, f domain.ListFilter) ([]*domain.Transaction, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []*domain.Transaction{}
	for _, t := range r.txs {
		if (f.AccountID == "" || t.AccountID() == f.AccountID) && (f.Status == "" || t.Status() == f.Status) {
			out = append(out, &t)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].CreatedAt().Equal(out[j].CreatedAt()) {
			return out[i].CreatedAt().After(out[j].CreatedAt())
		}
		return out[i].ID() > out[j].ID()
	})
	if f.Offset >= len(out) {
		return []*domain.Transaction{}, nil
	}
	out = out[f.Offset:]
	if f.Limit > 0 && len(out) > f.Limit {
		out = out[:f.Limit]
	}
	return out, nil
}

func (r *Repository) Update(_ context.Context, id domain.ID, change func(*domain.Transaction) error) (*domain.Transaction, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	t, ok := r.txs[id]
	if !ok {
		return nil, domain.ErrNotFound
	}
	if err := change(&t); err != nil {
		return nil, err
	}
	r.txs[id] = t
	return &t, nil
}

// Accounts is a fixed AccountDirectory.
type Accounts struct {
	mu       sync.Mutex
	accounts map[domain.ID]domain.AccountInfo
	// Err, when set, is returned by every lookup (simulates an outage).
	Err error
}

// NewAccounts returns an empty directory.
func NewAccounts() *Accounts { return &Accounts{accounts: map[domain.ID]domain.AccountInfo{}} }

// Put adds or replaces an account.
func (a *Accounts) Put(info domain.AccountInfo) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.accounts[info.ID] = info
}

func (a *Accounts) GetAccount(_ context.Context, id domain.ID) (domain.AccountInfo, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.Err != nil {
		return domain.AccountInfo{}, a.Err
	}
	info, ok := a.accounts[id]
	if !ok {
		return domain.AccountInfo{}, domain.ErrAccountNotFound
	}
	return info, nil
}

// Scorer is a configurable domain.Scorer. With Fn unset it approves
// everything with score 0.
type Scorer struct {
	mu    sync.Mutex
	Fn    func(*domain.Transaction) (domain.RiskAssessment, error)
	calls int
}

func (s *Scorer) Score(_ context.Context, t *domain.Transaction) (domain.RiskAssessment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls++
	if s.Fn == nil {
		return domain.RiskAssessment{Score: 0, Decision: domain.RiskApprove}, nil
	}
	return s.Fn(t)
}

// Calls returns how many times Score was called.
func (s *Scorer) Calls() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.calls
}
