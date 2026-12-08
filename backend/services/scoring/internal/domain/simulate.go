package domain

import (
	"errors"
	"fmt"
	"sort"
	"time"
)

// Limits of a replay ("what if" on past evaluations).
const (
	MaxSimulateChanges     = 20
	MaxSimulateEvaluations = 50_000
	DefaultSimulateSample  = 25
	MaxSimulateSample      = 100
)

// ChangeOp says what a replay does to the current rule set.
type ChangeOp string

const (
	OpReplace ChangeOp = "replace" // a rule gets a new definition, keeping its id
	OpAdd     ChangeOp = "add"     // a new rule
	OpDisable ChangeOp = "disable" // a rule stops firing
)

// RuleChange is one validated change. Rule is set for replace and add,
// RuleID for replace and disable.
type RuleChange struct {
	Op     ChangeOp
	RuleID ID
	Rule   *Rule
}

// WithFieldPrefix returns err with prefix put before its field, so the
// client sees where in a nested request the problem is. Other errors are
// returned as they are.
func WithFieldPrefix(err error, prefix string) error {
	var ve *ValidationError
	if errors.As(err, &ve) {
		return &ValidationError{Field: prefix + ve.Field, Reason: ve.Reason}
	}
	return err
}

// ApplyChanges returns the rule set a replay runs: current with the
// changes applied in order. The current rules are not modified. A rule id
// that does not exist is a validation error of changes[i].rule_id; two
// rules ending up with one name is ErrRuleNameTaken, as in POST /rules.
func ApplyChanges(current []*Rule, changes []RuleChange) ([]*Rule, error) {
	out := make([]*Rule, len(current))
	copy(out, current)
	index := func(id ID) int {
		for i, r := range out {
			if r.ID() == id {
				return i
			}
		}
		return -1
	}
	for i, c := range changes {
		switch c.Op {
		case OpAdd:
			out = append(out, c.Rule)
			continue
		case OpReplace, OpDisable:
		default:
			return nil, invalid(fmt.Sprintf("changes[%d].op", i), "must be replace, add or disable")
		}
		at := index(c.RuleID)
		if at < 0 {
			return nil, invalid(fmt.Sprintf("changes[%d].rule_id", i), "no rule with this id")
		}
		if c.Op == OpReplace {
			out[at] = c.Rule
		} else {
			off := *out[at]
			off.enabled = false
			out[at] = &off
		}
	}
	names := map[string]bool{}
	for _, r := range out {
		if names[r.Name()] {
			return nil, fmt.Errorf("%w: %q", ErrRuleNameTaken, r.Name())
		}
		names[r.Name()] = true
	}
	return out, nil
}

// NeedsMerchantName reports whether an enabled rule looks at the merchant.
func NeedsMerchantName(rules []*Rule) bool {
	for _, r := range rules {
		if r.Enabled() && r.Kind() == KindMerchantKeywords {
			return true
		}
	}
	return false
}

// Reasons a stored evaluation cannot support every rule of a replay.
const ReasonMerchantNameMissing = "merchant_name_missing"

// IncompleteFor says why ev's stored facts cannot support every rule, or
// "" when they can. Purchases always have a merchant, so an empty name
// means the evaluation was stored before names were kept.
func IncompleteFor(ev Evaluation, rules []*Rule) string {
	if ev.Kind == "purchase" && ev.MerchantName == "" && NeedsMerchantName(rules) {
		return ReasonMerchantNameMissing
	}
	return ""
}

// FactsOf rebuilds the facts of a stored evaluation, without history.
func FactsOf(ev Evaluation, bankZone *time.Location) Facts {
	return Facts{
		TransactionID:  ev.TransactionID,
		AccountID:      ev.AccountID,
		Kind:           ev.Kind,
		Amount:         ev.Amount,
		MerchantName:   ev.MerchantName,
		CounterpartyID: ev.CounterpartyID,
		OccurredAt:     ev.OccurredAt,
		LocalHour:      ev.OccurredAt.In(bankZone).Hour(),
	}
}

// Transition counts evaluations whose decision moved From -> To.
type Transition struct {
	From, To Decision
	Count    int
}

// DayComparison is one bank day of a replay.
type DayComparison struct {
	Date          string // YYYY-MM-DD in the bank zone
	Before, After DecisionCounts
}

// RuleComparison is how often a rule fired before and in the replay.
type RuleComparison struct {
	RuleID                ID
	Name                  string
	HitsBefore, HitsAfter int
}

// ChangedEvaluation is one evaluation whose decision changed.
type ChangedEvaluation struct {
	TransactionID                 string
	OccurredAt                    time.Time
	Amount                        Money
	ScoreBefore, ScoreAfter       int
	DecisionBefore, DecisionAfter Decision
}

// Simulation is the outcome of a replay.
type Simulation struct {
	Evaluations       int
	Before, After     DecisionCounts
	Transitions       []Transition
	Daily             []DayComparison
	Rules             []RuleComparison
	Changed           []ChangedEvaluation
	Incomplete        int
	IncompleteReasons []string
}

// Comparison adds up stored evaluations and their replays.
type Comparison struct {
	zone       *time.Location
	sim        Simulation
	days       map[string]*DayComparison
	moves      map[[2]Decision]int
	hitsBefore map[ID]int
	hitsAfter  map[ID]int
	changed    []ChangedEvaluation
	reasons    map[string]bool
}

// NewComparison prepares one entry per bank day of w, so days without
// evaluations show as zeros.
func NewComparison(w Window, zone *time.Location) *Comparison {
	c := &Comparison{zone: zone, days: map[string]*DayComparison{}, moves: map[[2]Decision]int{},
		hitsBefore: map[ID]int{}, hitsAfter: map[ID]int{}, reasons: map[string]bool{}}
	last := w.To.Add(-time.Nanosecond).In(zone)
	end := time.Date(last.Year(), last.Month(), last.Day(), 0, 0, 0, 0, zone)
	first := w.From.In(zone)
	for d := time.Date(first.Year(), first.Month(), first.Day(), 0, 0, 0, 0, zone); !d.After(end); d = d.AddDate(0, 0, 1) {
		day := &DayComparison{Date: d.Format(time.DateOnly)}
		c.days[day.Date] = day
		c.sim.Daily = append(c.sim.Daily, DayComparison{Date: day.Date})
	}
	return c
}

// Add records a stored evaluation, its replay and why the replay may be
// incomplete ("" when it is not).
func (c *Comparison) Add(before, after Evaluation, incomplete string) {
	c.sim.Evaluations++
	c.sim.Before.Add(before.Decision)
	c.sim.After.Add(after.Decision)
	if day, ok := c.days[before.OccurredAt.In(c.zone).Format(time.DateOnly)]; ok {
		day.Before.Add(before.Decision)
		day.After.Add(after.Decision)
	}
	for _, h := range before.Hits {
		c.hitsBefore[h.RuleID]++
	}
	for _, h := range after.Hits {
		c.hitsAfter[h.RuleID]++
	}
	if incomplete != "" {
		c.sim.Incomplete++
		c.reasons[incomplete] = true
	}
	if before.Decision != after.Decision {
		c.moves[[2]Decision{before.Decision, after.Decision}]++
		c.changed = append(c.changed, ChangedEvaluation{
			TransactionID: before.TransactionID, OccurredAt: before.OccurredAt, Amount: before.Amount,
			ScoreBefore: before.Score, ScoreAfter: after.Score,
			DecisionBefore: before.Decision, DecisionAfter: after.Decision,
		})
	}
}

var decisionOrder = map[Decision]int{DecisionApprove: 0, DecisionReview: 1, DecisionDecline: 2}

// Result finishes the comparison. rules lists every rule to report: the
// current ones and the candidates (a replaced rule shows its new name).
// sample caps the list of changed evaluations, biggest score change first.
func (c *Comparison) Result(current, candidates []*Rule, sample int) Simulation {
	sim := c.sim
	for i := range sim.Daily {
		sim.Daily[i] = *c.days[sim.Daily[i].Date]
	}

	for k, n := range c.moves {
		sim.Transitions = append(sim.Transitions, Transition{From: k[0], To: k[1], Count: n})
	}
	sort.Slice(sim.Transitions, func(i, j int) bool {
		a, b := sim.Transitions[i], sim.Transitions[j]
		if a.From != b.From {
			return decisionOrder[a.From] < decisionOrder[b.From]
		}
		return decisionOrder[a.To] < decisionOrder[b.To]
	})

	seen := map[ID]bool{}
	for _, list := range [][]*Rule{candidates, current} {
		for _, r := range list {
			if seen[r.ID()] {
				continue
			}
			seen[r.ID()] = true
			sim.Rules = append(sim.Rules, RuleComparison{RuleID: r.ID(), Name: r.Name(),
				HitsBefore: c.hitsBefore[r.ID()], HitsAfter: c.hitsAfter[r.ID()]})
		}
	}
	sort.SliceStable(sim.Rules, func(i, j int) bool {
		a, b := sim.Rules[i], sim.Rules[j]
		if a.HitsAfter != b.HitsAfter {
			return a.HitsAfter > b.HitsAfter
		}
		if a.HitsBefore != b.HitsBefore {
			return a.HitsBefore > b.HitsBefore
		}
		return a.Name < b.Name
	})

	changed := append([]ChangedEvaluation(nil), c.changed...)
	sort.SliceStable(changed, func(i, j int) bool {
		di, dj := abs(changed[i].ScoreAfter-changed[i].ScoreBefore), abs(changed[j].ScoreAfter-changed[j].ScoreBefore)
		if di != dj {
			return di > dj
		}
		return changed[i].OccurredAt.Before(changed[j].OccurredAt)
	})
	sim.Changed = changed[:min(sample, len(changed))]

	for r := range c.reasons {
		sim.IncompleteReasons = append(sim.IncompleteReasons, r)
	}
	sort.Strings(sim.IncompleteReasons)
	return sim
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
