// Package app holds the use cases of scoring-service: managing rules and
// evaluating transactions.
package app

import (
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// Service runs the scoring use cases.
type Service struct {
	rules    domain.RuleRepository
	evals    domain.EvaluationRepository
	policy   domain.Policy
	bankZone *time.Location
	// graphEdgeLimit caps the transfer neighbourhood loaded per evaluation.
	graphEdgeLimit int
	// replayTimeout bounds one replay; the HTTP server stops writing after
	// 30 s but would not stop the work.
	replayTimeout time.Duration
	now           func() time.Time
	newID         func() domain.ID
}

// Option customises a Service.
type Option func(*Service)

// WithClock replaces the clock; used in tests.
func WithClock(now func() time.Time) Option { return func(s *Service) { s.now = now } }

// WithReplayTimeout changes how long a replay may run (default 25 s).
func WithReplayTimeout(d time.Duration) Option { return func(s *Service) { s.replayTimeout = d } }

// NewService creates the service.
func NewService(rules domain.RuleRepository, evals domain.EvaluationRepository, policy domain.Policy, bankZone *time.Location, opts ...Option) *Service {
	s := &Service{rules: rules, evals: evals, policy: policy, bankZone: bankZone,
		graphEdgeLimit: 2000, replayTimeout: 25 * time.Second, now: time.Now, newID: domain.NewID}
	for _, o := range opts {
		o(s)
	}
	return s
}

// Policy returns the decision thresholds in use.
func (s *Service) Policy() domain.Policy { return s.policy }
