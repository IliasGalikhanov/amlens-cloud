// Package app holds the use cases of transactions-service, one per file.
package app

import (
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// Service runs the transaction use cases.
type Service struct {
	repo     domain.Repository
	accounts domain.AccountDirectory
	scorer   domain.Scorer
	bankZone *time.Location
	now      func() time.Time
	newID    func() domain.ID
}

// Option customises a Service.
type Option func(*Service)

// WithClock replaces the clock; used in tests.
func WithClock(now func() time.Time) Option { return func(s *Service) { s.now = now } }

// NewService creates the service. bankZone defines when the bank day,
// and so the daily limit, starts.
func NewService(repo domain.Repository, accounts domain.AccountDirectory, scorer domain.Scorer, bankZone *time.Location, opts ...Option) *Service {
	s := &Service{repo: repo, accounts: accounts, scorer: scorer, bankZone: bankZone, now: time.Now, newID: domain.NewID}
	for _, o := range opts {
		o(s)
	}
	return s
}
