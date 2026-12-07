// Package app holds the use cases of accounts-service. Each use case lives in
// its own file. Use cases parse input into domain values, call the aggregate
// and persist the result through the repository interface.
package app

import (
	"crypto/rand"
	"math/big"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Service runs the account use cases.
type Service struct {
	repo      domain.Repository
	now       func() time.Time
	newID     func() domain.ID
	newNumber func() domain.Number
}

// Option customises a Service; used by tests to fix time and identifiers.
type Option func(*Service)

// WithClock replaces the clock.
func WithClock(now func() time.Time) Option { return func(s *Service) { s.now = now } }

// WithIDs replaces the id and number generators.
func WithIDs(id func() domain.ID, number func() domain.Number) Option {
	return func(s *Service) { s.newID, s.newNumber = id, number }
}

// NewService creates the service.
func NewService(repo domain.Repository, opts ...Option) *Service {
	s := &Service{repo: repo, now: time.Now, newID: domain.NewID, newNumber: randomNumber}
	for _, o := range opts {
		o(s)
	}
	return s
}

// randomNumber returns "AF" and 18 random digits.
func randomNumber() domain.Number {
	limit := new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)
	n, err := rand.Int(rand.Reader, limit)
	if err != nil {
		panic("crypto/rand failed: " + err.Error())
	}
	return domain.Number("AF" + leftPad(n.String(), 18))
}

func leftPad(s string, n int) string {
	for len(s) < n {
		s = "0" + s
	}
	return s
}
