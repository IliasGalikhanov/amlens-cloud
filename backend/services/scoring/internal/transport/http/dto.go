package http

import (
	"encoding/json"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

type ruleRequest struct {
	Name    string          `json:"name"`
	Kind    string          `json:"kind"`
	Params  json.RawMessage `json:"params"`
	Score   int             `json:"score"`
	Enabled *bool           `json:"enabled"`
}

type ruleResponse struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Kind      string          `json:"kind"`
	Params    json.RawMessage `json:"params"`
	Score     int             `json:"score"`
	Enabled   bool            `json:"enabled"`
	CreatedAt time.Time       `json:"created_at"`
	UpdatedAt time.Time       `json:"updated_at"`
}

func toRuleResponse(r *domain.Rule) ruleResponse {
	return ruleResponse{
		ID: string(r.ID()), Name: r.Name(), Kind: string(r.Kind()), Params: r.Condition().Params(),
		Score: r.Score(), Enabled: r.Enabled(), CreatedAt: r.CreatedAt(), UpdatedAt: r.UpdatedAt(),
	}
}

type evaluateRequest struct {
	TransactionID         string    `json:"transaction_id"`
	AccountID             string    `json:"account_id"`
	Kind                  string    `json:"kind"`
	Amount                string    `json:"amount"`
	Currency              string    `json:"currency"`
	MerchantName          string    `json:"merchant_name"`
	CounterpartyAccountID string    `json:"counterparty_account_id"`
	OccurredAt            time.Time `json:"occurred_at"`
}

type hitResponse struct {
	RuleID   string `json:"rule_id"`
	RuleName string `json:"rule_name"`
	Kind     string `json:"kind"`
	Score    int    `json:"score"`
	Detail   string `json:"detail"`
}

type evaluationResponse struct {
	TransactionID string        `json:"transaction_id"`
	AccountID     string        `json:"account_id"`
	Score         int           `json:"score"`
	Decision      string        `json:"decision"`
	Hits          []hitResponse `json:"hits"`
	OccurredAt    time.Time     `json:"occurred_at"`
	EvaluatedAt   time.Time     `json:"evaluated_at"`
}

func toEvaluationResponse(ev domain.Evaluation) evaluationResponse {
	hits := make([]hitResponse, 0, len(ev.Hits))
	for _, h := range ev.Hits {
		hits = append(hits, hitResponse{RuleID: string(h.RuleID), RuleName: h.RuleName, Kind: string(h.Kind), Score: h.Score, Detail: h.Detail})
	}
	return evaluationResponse{
		TransactionID: ev.TransactionID, AccountID: ev.AccountID, Score: ev.Score, Decision: string(ev.Decision),
		Hits: hits, OccurredAt: ev.OccurredAt, EvaluatedAt: ev.CreatedAt,
	}
}

type policyResponse struct {
	ReviewAt  int `json:"review_at"`
	DeclineAt int `json:"decline_at"`
	MaxScore  int `json:"max_score"`
}
