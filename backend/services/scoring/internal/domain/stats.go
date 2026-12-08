package domain

import (
	"fmt"
	"sort"
	"time"
)

// Limits of the analytics windows.
const (
	DefaultStatsWindow = 24 * time.Hour
	MaxStatsWindow     = 92 * 24 * time.Hour
	// MaxSimulateWindow bounds a replay: it re-scores every evaluation.
	MaxSimulateWindow = 31 * 24 * time.Hour
)

// Window is the half-open range [From, To) of evaluation times
// (OccurredAt) that analytics look at.
type Window struct {
	From, To time.Time
}

// NewWindow checks that from is before to and the window is at most
// longest. Errors name the field the client should fix.
func NewWindow(from, to time.Time, longest time.Duration) (Window, error) {
	if !from.Before(to) {
		return Window{}, invalid("from", "must be before to")
	}
	if to.Sub(from) > longest {
		return Window{}, invalid("to", fmt.Sprintf("window must be at most %d days; ask for a shorter one", longest/(24*time.Hour)))
	}
	return Window{From: from.UTC(), To: to.UTC()}, nil
}

// DecisionCounts counts evaluations per decision.
type DecisionCounts struct {
	Approve, Review, Decline int
}

// Add counts one evaluation with decision d.
func (c *DecisionCounts) Add(d Decision) {
	switch d {
	case DecisionApprove:
		c.Approve++
	case DecisionReview:
		c.Review++
	case DecisionDecline:
		c.Decline++
	}
}

// RuleHits is how often one rule fired in a window: in how many
// evaluations, the score it added in total and the decisions of those
// evaluations.
type RuleHits struct {
	Hits, Points int
	ByDecision   DecisionCounts
}

// RuleStat pairs a rule with its hits.
type RuleStat struct {
	Rule *Rule
	RuleHits
}

// RuleStats lists every rule, including those that never fired, most hits
// first. Hits of rules that no longer exist are dropped.
func RuleStats(rules []*Rule, hits map[ID]RuleHits) []RuleStat {
	out := make([]RuleStat, 0, len(rules))
	for _, r := range rules {
		out = append(out, RuleStat{Rule: r, RuleHits: hits[r.ID()]})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Hits != out[j].Hits {
			return out[i].Hits > out[j].Hits
		}
		return out[i].Rule.Name() < out[j].Rule.Name()
	})
	return out
}
