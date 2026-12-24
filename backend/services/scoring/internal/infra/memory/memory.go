// Package memory has in-memory repositories for tests.
package memory

import (
	"context"
	"sort"
	"sync"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// Rules is an in-memory RuleRepository.
type Rules struct {
	mu    sync.Mutex
	rules map[domain.ID]domain.Rule
}

// NewRules returns an empty rule repository.
func NewRules() *Rules { return &Rules{rules: map[domain.ID]domain.Rule{}} }

func (r *Rules) Create(_ context.Context, rule *domain.Rule) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, x := range r.rules {
		if x.Name() == rule.Name() {
			return domain.ErrRuleNameTaken
		}
	}
	r.rules[rule.ID()] = *rule
	return nil
}

func (r *Rules) Get(_ context.Context, id domain.ID) (*domain.Rule, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	x, ok := r.rules[id]
	if !ok {
		return nil, domain.ErrRuleNotFound
	}
	return &x, nil
}

func (r *Rules) List(context.Context) ([]*domain.Rule, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []*domain.Rule{}
	for _, x := range r.rules {
		out = append(out, &x)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name() < out[j].Name() })
	return out, nil
}

func (r *Rules) Update(_ context.Context, id domain.ID, change func(*domain.Rule) error) (*domain.Rule, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	x, ok := r.rules[id]
	if !ok {
		return nil, domain.ErrRuleNotFound
	}
	if err := change(&x); err != nil {
		return nil, err
	}
	for otherID, other := range r.rules {
		if otherID != id && other.Name() == x.Name() {
			return nil, domain.ErrRuleNameTaken
		}
	}
	r.rules[id] = x
	return &x, nil
}

// Evaluations is an in-memory EvaluationRepository.
type Evaluations struct {
	mu    sync.Mutex
	evals map[string]domain.Evaluation
}

// NewEvaluations returns an empty evaluation repository.
func NewEvaluations() *Evaluations { return &Evaluations{evals: map[string]domain.Evaluation{}} }

func (e *Evaluations) Save(_ context.Context, ev domain.Evaluation) (domain.Evaluation, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if existing, ok := e.evals[ev.TransactionID]; ok {
		return existing, nil
	}
	e.evals[ev.TransactionID] = ev
	return ev, nil
}

func (e *Evaluations) Get(_ context.Context, txID string) (domain.Evaluation, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	ev, ok := e.evals[txID]
	if !ok {
		return domain.Evaluation{}, domain.ErrEvaluationNotFound
	}
	return ev, nil
}

func (e *Evaluations) CountRecent(_ context.Context, accountID string, since, until time.Time, exclude string) (int, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	n := 0
	for _, ev := range e.evals {
		if ev.AccountID == accountID && ev.TransactionID != exclude &&
			!ev.OccurredAt.Before(since) && ev.OccurredAt.Before(until) {
			n++
		}
	}
	return n, nil
}

func (e *Evaluations) History(_ context.Context, accountID, counterpartyID string, before time.Time, exclude string) (domain.AccountHistory, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	var (
		h       domain.AccountHistory
		amounts []float64
	)
	for _, ev := range e.evals {
		if ev.AccountID != accountID || ev.TransactionID == exclude ||
			ev.OccurredAt.Before(before.Add(-domain.ModelUsualWindow)) || !ev.OccurredAt.Before(before) {
			continue
		}
		amounts = append(amounts, float64(ev.Amount.Minor()))
		if !ev.OccurredAt.Before(before.Add(-domain.ModelDayWindow)) {
			h.Count24h++
		}
		if !ev.OccurredAt.Before(before.Add(-domain.ModelBurstWindow)) {
			h.Count10m++
		}
		if ev.Kind == "transfer" && counterpartyID != "" && ev.CounterpartyID == counterpartyID {
			h.KnownRecipient = true
		}
	}
	if n := len(amounts); n > 0 {
		sort.Float64s(amounts)
		h.Count30d = n
		h.MedianMinor = (amounts[(n-1)/2] + amounts[n/2]) / 2
	}
	return h, nil
}

func (e *Evaluations) TransferNeighbourhood(_ context.Context, seeds []string, hops int, since, until time.Time, limit int) ([]domain.Transfer, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	type pair struct{ from, to string }
	counts := map[pair]int{}
	for _, ev := range e.evals {
		if ev.Kind == "transfer" && ev.CounterpartyID != "" && !ev.OccurredAt.Before(since) && ev.OccurredAt.Before(until) {
			counts[pair{ev.AccountID, ev.CounterpartyID}]++
		}
	}
	reached := map[string]bool{}
	frontier := map[string]bool{}
	for _, s := range seeds {
		reached[s], frontier[s] = true, true
	}
	for step := 0; step < hops && len(frontier) > 0; step++ {
		next := map[string]bool{}
		for p := range counts {
			for _, pair := range [][2]string{{p.from, p.to}, {p.to, p.from}} {
				if frontier[pair[0]] && !reached[pair[1]] {
					reached[pair[1]], next[pair[1]] = true, true
				}
			}
		}
		frontier = next
	}
	out := []domain.Transfer{}
	for p, n := range counts {
		if reached[p.from] && reached[p.to] && len(out) < limit {
			out = append(out, domain.Transfer{From: p.from, To: p.to, Count: n})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].From != out[j].From {
			return out[i].From < out[j].From
		}
		return out[i].To < out[j].To
	})
	return out, nil
}

func (e *Evaluations) CountHits(_ context.Context, w domain.Window) (int, map[domain.ID]domain.RuleHits, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	n, hits := 0, map[domain.ID]domain.RuleHits{}
	for _, ev := range e.evals {
		if ev.OccurredAt.Before(w.From) || !ev.OccurredAt.Before(w.To) {
			continue
		}
		n++
		for _, h := range ev.Hits {
			rh := hits[h.RuleID]
			rh.Hits++
			rh.Points += h.Score
			rh.ByDecision.Add(ev.Decision)
			hits[h.RuleID] = rh
		}
	}
	return n, hits, nil
}

func (e *Evaluations) InWindow(_ context.Context, w domain.Window, limit int) ([]domain.Evaluation, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := []domain.Evaluation{}
	for _, ev := range e.evals {
		if !ev.OccurredAt.Before(w.From) && ev.OccurredAt.Before(w.To) {
			out = append(out, ev)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].OccurredAt.Equal(out[j].OccurredAt) {
			return out[i].OccurredAt.Before(out[j].OccurredAt)
		}
		return out[i].TransactionID < out[j].TransactionID
	})
	return out[:min(limit, len(out))], nil
}
