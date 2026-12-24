package domain

import (
	"context"
	"fmt"
	"sort"
	"time"
)

// Decision is what scoring recommends for a transaction.
type Decision string

const (
	DecisionApprove Decision = "approve"
	DecisionReview  Decision = "review"
	DecisionDecline Decision = "decline"
)

// Policy turns a risk score into a decision.
type Policy struct {
	ReviewAt  int // score from which an analyst must look
	DeclineAt int // score from which the transaction is refused
}

// NewPolicy validates 0 < reviewAt < declineAt <= 100.
func NewPolicy(reviewAt, declineAt int) (Policy, error) {
	if reviewAt < 1 || declineAt <= reviewAt || declineAt > MaxScore {
		return Policy{}, fmt.Errorf("need 0 < review threshold (%d) < decline threshold (%d) <= 100", reviewAt, declineAt)
	}
	return Policy{ReviewAt: reviewAt, DeclineAt: declineAt}, nil
}

// Decide maps a score to a decision.
func (p Policy) Decide(score int) Decision {
	switch {
	case score >= p.DeclineAt:
		return DecisionDecline
	case score >= p.ReviewAt:
		return DecisionReview
	}
	return DecisionApprove
}

// Hit is one rule that fired, kept so the decision can be explained.
type Hit struct {
	RuleID   ID
	RuleName string
	Kind     Kind
	Score    int
	Detail   string
}

// Evaluation is the scored result for one transaction.
type Evaluation struct {
	TransactionID  string
	AccountID      string
	Kind           string
	CounterpartyID string // transfers only; builds the transfer graph
	MerchantName   string // purchases only; lets a replay run merchant rules
	Amount         Money
	OccurredAt     time.Time
	Score          int
	Decision       Decision
	Hits           []Hit
	CreatedAt      time.Time
}

// Evaluate runs the enabled rules on the facts: the scores of the rules
// that fire are added up, capped at 100, and the policy picks the decision.
// The model sees the same signs as the fixed rules, so its points would count
// them twice: they can lift a transaction to review but never to decline.
func Evaluate(rules []*Rule, f Facts, p Policy, now time.Time) Evaluation {
	ev := Evaluation{
		TransactionID:  f.TransactionID,
		AccountID:      f.AccountID,
		Kind:           f.Kind,
		CounterpartyID: f.CounterpartyID,
		MerchantName:   f.MerchantName,
		Amount:         f.Amount,
		OccurredAt:     normaliseTime(f.OccurredAt),
		Hits:           []Hit{},
		CreatedAt:      normaliseTime(now),
	}
	fixed := 0 // score without the model
	for _, r := range rules {
		if !r.Enabled() {
			continue
		}
		if fired, detail := r.Condition().Check(f); fired {
			ev.Hits = append(ev.Hits, Hit{RuleID: r.ID(), RuleName: r.Name(), Kind: r.Kind(), Score: r.Score(), Detail: detail})
			ev.Score += r.Score()
			if r.Kind() != KindModel {
				fixed += r.Score()
			}
		}
	}
	// Strongest reasons first, so the explanation reads top-down.
	sort.SliceStable(ev.Hits, func(i, j int) bool { return ev.Hits[i].Score > ev.Hits[j].Score })
	ev.Score = min(ev.Score, MaxScore)
	if fixed < p.DeclineAt {
		ev.Score = min(ev.Score, p.DeclineAt-1)
	}
	ev.Decision = p.Decide(ev.Score)
	return ev
}

// VelocityWindows lists the windows the enabled velocity rules need, so
// the application layer can count recent transactions once per window.
func VelocityWindows(rules []*Rule) []time.Duration {
	seen := map[time.Duration]bool{}
	var out []time.Duration
	for _, r := range rules {
		if v, ok := r.Condition().(Velocity); ok && r.Enabled() && !seen[v.Window] {
			seen[v.Window] = true
			out = append(out, v.Window)
		}
	}
	return out
}

// RuleRepository stores rules.
type RuleRepository interface {
	Create(ctx context.Context, r *Rule) error // ErrRuleNameTaken
	Get(ctx context.Context, id ID) (*Rule, error)
	List(ctx context.Context) ([]*Rule, error)
	Update(ctx context.Context, id ID, change func(*Rule) error) (*Rule, error)
}

// EvaluationRepository stores evaluations; they double as the account
// history that velocity rules count.
type EvaluationRepository interface {
	// Save stores ev. If the transaction was already evaluated it keeps the
	// first result and returns it, so retried calls give the same answer.
	Save(ctx context.Context, ev Evaluation) (Evaluation, error)
	// Get returns ErrEvaluationNotFound when the transaction is unknown.
	Get(ctx context.Context, transactionID string) (Evaluation, error)
	// CountRecent counts the account's evaluated transactions with
	// OccurredAt in [since, until), excluding excludeTransactionID.
	CountRecent(ctx context.Context, accountID string, since, until time.Time, excludeTransactionID string) (int, error)
	// History sums up the account's evaluated transactions before `before`,
	// excluding excludeTransactionID. counterpartyID may be empty.
	History(ctx context.Context, accountID, counterpartyID string, before time.Time, excludeTransactionID string) (AccountHistory, error)
	// TransferNeighbourhood returns transfers with OccurredAt in
	// [since, until) between accounts at most hops transfers away from the
	// seeds, in either direction, aggregated per direction. At most limit
	// edges are returned, so a huge hub cannot stall scoring.
	TransferNeighbourhood(ctx context.Context, seeds []string, hops int, since, until time.Time, limit int) ([]Transfer, error)
	// CountHits counts the evaluations with OccurredAt in w and, per rule
	// id, how often the rule fired in them.
	CountHits(ctx context.Context, w Window) (evaluations int, hits map[ID]RuleHits, err error)
	// InWindow returns at most limit evaluations with OccurredAt in w,
	// oldest first.
	InWindow(ctx context.Context, w Window, limit int) ([]Evaluation, error)
}
