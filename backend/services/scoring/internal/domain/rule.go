// Package domain holds the scoring rules, the decision policy and the
// evaluation of a transaction. It knows nothing about HTTP or SQL.
package domain

import (
	"encoding/json"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// ID identifies a rule.
type ID string

// NewID returns a random UUID v4.
func NewID() ID { return ID(uuid.NewString()) }

// ParseID accepts a UUID.
func ParseID(s string) (ID, error) {
	u, err := uuid.Parse(s)
	if err != nil {
		return "", invalid("id", "must be a UUID")
	}
	return ID(u.String()), nil
}

// MaxScore caps both a rule's weight and a transaction's total risk.
const MaxScore = 100

// Rule is the aggregate root: a named condition with a risk weight.
type Rule struct {
	id        ID
	name      string
	condition Condition
	score     int
	enabled   bool
	createdAt time.Time
	updatedAt time.Time
}

// RuleSpec is the editable part of a rule.
type RuleSpec struct {
	Name    string
	Kind    Kind
	Params  json.RawMessage
	Score   int
	Enabled bool
}

func (s RuleSpec) validate() (string, Condition, error) {
	name := strings.TrimSpace(s.Name)
	if n := utf8.RuneCountInString(name); n < 3 || n > 100 {
		return "", nil, invalid("name", "must be 3 to 100 characters")
	}
	if s.Score < 1 || s.Score > MaxScore {
		return "", nil, invalid("score", "must be 1 to 100")
	}
	c, err := ParseCondition(s.Kind, s.Params)
	if err != nil {
		return "", nil, err
	}
	return name, c, nil
}

// NewRule creates a rule.
func NewRule(id ID, spec RuleSpec, now time.Time) (*Rule, error) {
	name, c, err := spec.validate()
	if err != nil {
		return nil, err
	}
	now = normaliseTime(now)
	return &Rule{id: id, name: name, condition: c, score: spec.Score, enabled: spec.Enabled, createdAt: now, updatedAt: now}, nil
}

// Change replaces the rule's definition; the id and creation time stay.
func (r *Rule) Change(spec RuleSpec, now time.Time) error {
	name, c, err := spec.validate()
	if err != nil {
		return err
	}
	r.name, r.condition, r.score, r.enabled = name, c, spec.Score, spec.Enabled
	r.updatedAt = normaliseTime(now)
	return nil
}

func (r *Rule) ID() ID               { return r.id }
func (r *Rule) Name() string         { return r.name }
func (r *Rule) Kind() Kind           { return r.condition.Kind() }
func (r *Rule) Condition() Condition { return r.condition }
func (r *Rule) Score() int           { return r.score }
func (r *Rule) Enabled() bool        { return r.enabled }
func (r *Rule) CreatedAt() time.Time { return r.createdAt }
func (r *Rule) UpdatedAt() time.Time { return r.updatedAt }

// RestoreRule rebuilds a stored rule. Stored parameters were validated on
// write, but a parse error is still returned rather than ignored.
func RestoreRule(id ID, name string, kind Kind, params json.RawMessage, score int, enabled bool, createdAt, updatedAt time.Time) (*Rule, error) {
	c, err := ParseCondition(kind, params)
	if err != nil {
		return nil, err
	}
	return &Rule{id: id, name: name, condition: c, score: score, enabled: enabled,
		createdAt: createdAt.UTC(), updatedAt: updatedAt.UTC()}, nil
}

func normaliseTime(t time.Time) time.Time { return t.UTC().Truncate(time.Microsecond) }
