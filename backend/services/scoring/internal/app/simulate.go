package app

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// replayWorkers bounds the parallel history queries of one replay, so it
// leaves database connections for live scoring.
const replayWorkers = 4

// ChangeInput is one raw change of a replay request.
type ChangeInput struct {
	Op     string
	RuleID string
	Rule   *RuleInput // replace and add
}

// SimulateInput asks: what would scoring have decided on the evaluations
// of [From, To) with these changes to the rules and thresholds?
type SimulateInput struct {
	From, To  string
	Changes   []ChangeInput
	ReviewAt  *int // nil keeps the current threshold
	DeclineAt *int
	Sample    *int // nil means DefaultSimulateSample
}

// Simulate replays stored evaluations with a changed rule set. It only
// reads: no evaluation, rule or metric is written. The facts of each
// evaluation are rebuilt from storage with the same history loaders as live
// scoring; the decision compared is scoring's, not the transaction's final
// status.
func (s *Service) Simulate(ctx context.Context, in SimulateInput) (domain.Simulation, error) {
	if in.From == "" {
		return domain.Simulation{}, domain.Invalid("from", "is required")
	}
	if in.To == "" {
		return domain.Simulation{}, domain.Invalid("to", "is required")
	}
	w, err := s.window(in.From, in.To, domain.MaxSimulateWindow)
	if err != nil {
		return domain.Simulation{}, err
	}
	sample := domain.DefaultSimulateSample
	if in.Sample != nil {
		if *in.Sample < 0 || *in.Sample > domain.MaxSimulateSample {
			return domain.Simulation{}, domain.Invalid("sample", "must be 0 to 100")
		}
		sample = *in.Sample
	}
	policy, err := s.candidatePolicy(in.ReviewAt, in.DeclineAt)
	if err != nil {
		return domain.Simulation{}, err
	}
	changes, err := s.parseChanges(in.Changes)
	if err != nil {
		return domain.Simulation{}, err
	}

	current, err := s.rules.List(ctx)
	if err != nil {
		return domain.Simulation{}, err
	}
	candidates, err := domain.ApplyChanges(current, changes)
	if err != nil {
		return domain.Simulation{}, err
	}

	stored, err := s.evals.InWindow(ctx, w, domain.MaxSimulateEvaluations+1)
	if err != nil {
		return domain.Simulation{}, err
	}
	if len(stored) > domain.MaxSimulateEvaluations {
		return domain.Simulation{}, domain.Invalid("to",
			fmt.Sprintf("more than %d evaluations in the window; ask for a shorter one", domain.MaxSimulateEvaluations))
	}

	rctx, cancel := context.WithTimeout(ctx, s.replayTimeout)
	defer cancel()
	replayed, err := s.replay(rctx, stored, candidates, policy)
	if errors.Is(rctx.Err(), context.DeadlineExceeded) && ctx.Err() == nil {
		return domain.Simulation{}, domain.Invalid("to",
			fmt.Sprintf("replaying %d evaluations took too long; ask for a shorter window", len(stored)))
	}
	if err != nil {
		return domain.Simulation{}, err
	}
	cmp := domain.NewComparison(w, s.bankZone)
	for i, ev := range stored {
		cmp.Add(ev, replayed[i], domain.IncompleteFor(ev, candidates))
	}
	return cmp.Result(current, candidates, sample), nil
}

// replay re-scores each stored evaluation; the result at i belongs to
// stored[i].
func (s *Service) replay(ctx context.Context, stored []domain.Evaluation, rules []*domain.Rule, policy domain.Policy) ([]domain.Evaluation, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	out := make([]domain.Evaluation, len(stored))
	next := make(chan int)
	var (
		wg       sync.WaitGroup
		errOnce  sync.Once
		firstErr error
	)
	now := s.now()
	for range min(replayWorkers, len(stored)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range next {
				f := domain.FactsOf(stored[i], s.bankZone)
				if err := s.loadHistory(ctx, rules, &f); err != nil {
					errOnce.Do(func() { firstErr = err; cancel() })
					continue
				}
				out[i] = domain.Evaluate(rules, f, policy, now)
			}
		}()
	}
feed:
	for i := range stored {
		select {
		case next <- i:
		case <-ctx.Done():
			break feed
		}
	}
	close(next)
	wg.Wait()
	if firstErr != nil {
		return nil, firstErr
	}
	return out, ctx.Err()
}

// candidatePolicy applies the requested thresholds to the current ones.
func (s *Service) candidatePolicy(reviewAt, declineAt *int) (domain.Policy, error) {
	p := s.policy
	for _, t := range []struct {
		field string
		value *int
	}{{"policy.review_at", reviewAt}, {"policy.decline_at", declineAt}} {
		if t.value != nil && (*t.value < 1 || *t.value > domain.MaxScore) {
			return domain.Policy{}, domain.Invalid(t.field, "must be 1 to 100")
		}
	}
	if reviewAt != nil {
		p.ReviewAt = *reviewAt
	}
	if declineAt != nil {
		p.DeclineAt = *declineAt
	}
	if p.DeclineAt <= p.ReviewAt {
		return domain.Policy{}, domain.Invalid("policy.decline_at", fmt.Sprintf("must be above review_at (%d)", p.ReviewAt))
	}
	return domain.NewPolicy(p.ReviewAt, p.DeclineAt)
}

// parseChanges validates the changes like POST /rules does, with field
// names under changes[i].
func (s *Service) parseChanges(in []ChangeInput) ([]domain.RuleChange, error) {
	if len(in) > domain.MaxSimulateChanges {
		return nil, domain.Invalid("changes", fmt.Sprintf("at most %d changes", domain.MaxSimulateChanges))
	}
	out := make([]domain.RuleChange, 0, len(in))
	for i, c := range in {
		at := fmt.Sprintf("changes[%d].", i)
		ch := domain.RuleChange{Op: domain.ChangeOp(c.Op)}
		switch ch.Op {
		case domain.OpReplace, domain.OpAdd, domain.OpDisable:
		default:
			return nil, domain.Invalid(at+"op", "must be replace, add or disable")
		}
		if ch.Op != domain.OpAdd {
			id, err := domain.ParseID(c.RuleID)
			if err != nil {
				return nil, domain.Invalid(at+"rule_id", "must be the UUID of a rule")
			}
			ch.RuleID = id
		}
		if ch.Op != domain.OpDisable {
			if c.Rule == nil {
				return nil, domain.Invalid(at+"rule", "is required for "+c.Op)
			}
			id := ch.RuleID // replace keeps the rule's id, so hits compare
			if ch.Op == domain.OpAdd {
				id = s.newID()
			}
			r, err := domain.NewRule(id, c.Rule.spec(), s.now())
			if err != nil {
				return nil, domain.WithFieldPrefix(err, at+"rule.")
			}
			ch.Rule = r
		}
		out = append(out, ch)
	}
	return out, nil
}
