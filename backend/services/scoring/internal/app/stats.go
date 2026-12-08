package app

import (
	"context"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// window parses an RFC 3339 from/to pair. Empty values default to the 24
// hours before now (or before to).
func (s *Service) window(from, to string, longest time.Duration) (domain.Window, error) {
	end := s.now()
	if to != "" {
		t, err := time.Parse(time.RFC3339, to)
		if err != nil {
			return domain.Window{}, domain.Invalid("to", "must be an RFC 3339 time, e.g. 2026-12-07T00:00:00Z")
		}
		end = t
	}
	start := end.Add(-domain.DefaultStatsWindow)
	if from != "" {
		t, err := time.Parse(time.RFC3339, from)
		if err != nil {
			return domain.Window{}, domain.Invalid("from", "must be an RFC 3339 time, e.g. 2026-12-06T00:00:00Z")
		}
		start = t
	}
	return domain.NewWindow(start, end, longest)
}

// RuleStatsResult is how the rules behaved in a window.
type RuleStatsResult struct {
	Evaluations int
	Items       []domain.RuleStat
}

// RuleStats counts, for every rule, how often it fired in evaluations of
// transactions that occurred in the window [from, to).
func (s *Service) RuleStats(ctx context.Context, from, to string) (RuleStatsResult, error) {
	w, err := s.window(from, to, domain.MaxStatsWindow)
	if err != nil {
		return RuleStatsResult{}, err
	}
	rules, err := s.rules.List(ctx)
	if err != nil {
		return RuleStatsResult{}, err
	}
	n, hits, err := s.evals.CountHits(ctx, w)
	if err != nil {
		return RuleStatsResult{}, err
	}
	return RuleStatsResult{Evaluations: n, Items: domain.RuleStats(rules, hits)}, nil
}
