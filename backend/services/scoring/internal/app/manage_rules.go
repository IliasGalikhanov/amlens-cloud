package app

import (
	"context"
	"encoding/json"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// RuleInput is the raw rule definition from a request.
type RuleInput struct {
	Name    string
	Kind    string
	Params  json.RawMessage
	Score   int
	Enabled *bool // nil means enabled
}

func (in RuleInput) spec() domain.RuleSpec {
	enabled := in.Enabled == nil || *in.Enabled
	return domain.RuleSpec{Name: in.Name, Kind: domain.Kind(in.Kind), Params: in.Params, Score: in.Score, Enabled: enabled}
}

// CreateRule adds a rule; it takes effect on the next evaluation.
func (s *Service) CreateRule(ctx context.Context, in RuleInput) (*domain.Rule, error) {
	r, err := domain.NewRule(s.newID(), in.spec(), s.now())
	if err != nil {
		return nil, err
	}
	if err := s.rules.Create(ctx, r); err != nil {
		return nil, err
	}
	return r, nil
}

// UpdateRule replaces a rule's definition; use Enabled=false to switch it off.
func (s *Service) UpdateRule(ctx context.Context, id string, in RuleInput) (*domain.Rule, error) {
	ruleID, err := domain.ParseID(id)
	if err != nil {
		return nil, domain.ErrRuleNotFound
	}
	return s.rules.Update(ctx, ruleID, func(r *domain.Rule) error { return r.Change(in.spec(), s.now()) })
}

// GetRule returns one rule.
func (s *Service) GetRule(ctx context.Context, id string) (*domain.Rule, error) {
	ruleID, err := domain.ParseID(id)
	if err != nil {
		return nil, domain.ErrRuleNotFound
	}
	return s.rules.Get(ctx, ruleID)
}

// ListRules returns all rules, enabled or not.
func (s *Service) ListRules(ctx context.Context) ([]*domain.Rule, error) {
	return s.rules.List(ctx)
}
