package http

import (
	"net/http"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

type simulateRequest struct {
	From    string `json:"from"`
	To      string `json:"to"`
	Changes []struct {
		Op     string       `json:"op"`
		RuleID string       `json:"rule_id"`
		Rule   *ruleRequest `json:"rule"`
	} `json:"changes"`
	Policy *struct {
		ReviewAt  *int `json:"review_at"`
		DeclineAt *int `json:"decline_at"`
	} `json:"policy"`
	Sample *int `json:"sample"`
}

func (req simulateRequest) input() app.SimulateInput {
	in := app.SimulateInput{From: req.From, To: req.To, Sample: req.Sample}
	if req.Policy != nil {
		in.ReviewAt, in.DeclineAt = req.Policy.ReviewAt, req.Policy.DeclineAt
	}
	for _, c := range req.Changes {
		ch := app.ChangeInput{Op: c.Op, RuleID: c.RuleID}
		if c.Rule != nil {
			r := app.RuleInput(*c.Rule)
			ch.Rule = &r
		}
		in.Changes = append(in.Changes, ch)
	}
	return in
}

type moneyResponse struct {
	Amount   string `json:"amount"`
	Currency string `json:"currency"`
}

type transitionItem struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Count int    `json:"count"`
}

type dayItem struct {
	Date   string         `json:"date"`
	Before decisionCounts `json:"before"`
	After  decisionCounts `json:"after"`
}

type ruleComparisonItem struct {
	RuleID     string `json:"rule_id"`
	Name       string `json:"name"`
	HitsBefore int    `json:"hits_before"`
	HitsAfter  int    `json:"hits_after"`
}

type changedItem struct {
	TransactionID  string        `json:"transaction_id"`
	OccurredAt     time.Time     `json:"occurred_at"`
	Amount         moneyResponse `json:"amount"`
	ScoreBefore    int           `json:"score_before"`
	ScoreAfter     int           `json:"score_after"`
	DecisionBefore string        `json:"decision_before"`
	DecisionAfter  string        `json:"decision_after"`
}

type incompleteResponse struct {
	Count   int      `json:"count"`
	Reasons []string `json:"reasons"`
}

type simulateResponse struct {
	Evaluations int                  `json:"evaluations"`
	Before      decisionCounts       `json:"before"`
	After       decisionCounts       `json:"after"`
	Transitions []transitionItem     `json:"transitions"`
	Daily       []dayItem            `json:"daily"`
	Rules       []ruleComparisonItem `json:"rules"`
	Changed     []changedItem        `json:"changed"`
	Incomplete  incompleteResponse   `json:"incomplete"`
}

func toSimulateResponse(s domain.Simulation) simulateResponse {
	resp := simulateResponse{
		Evaluations: s.Evaluations,
		Before:      decisionCounts(s.Before),
		After:       decisionCounts(s.After),
		Transitions: make([]transitionItem, 0, len(s.Transitions)),
		Daily:       make([]dayItem, 0, len(s.Daily)),
		Rules:       make([]ruleComparisonItem, 0, len(s.Rules)),
		Changed:     make([]changedItem, 0, len(s.Changed)),
		Incomplete:  incompleteResponse{Count: s.Incomplete, Reasons: append([]string{}, s.IncompleteReasons...)},
	}
	for _, t := range s.Transitions {
		resp.Transitions = append(resp.Transitions, transitionItem{From: string(t.From), To: string(t.To), Count: t.Count})
	}
	for _, d := range s.Daily {
		resp.Daily = append(resp.Daily, dayItem{Date: d.Date, Before: decisionCounts(d.Before), After: decisionCounts(d.After)})
	}
	for _, r := range s.Rules {
		resp.Rules = append(resp.Rules, ruleComparisonItem{RuleID: string(r.RuleID), Name: r.Name, HitsBefore: r.HitsBefore, HitsAfter: r.HitsAfter})
	}
	for _, c := range s.Changed {
		resp.Changed = append(resp.Changed, changedItem{
			TransactionID: c.TransactionID, OccurredAt: c.OccurredAt,
			Amount:      moneyResponse{Amount: c.Amount.Amount(), Currency: string(c.Amount.Currency())},
			ScoreBefore: c.ScoreBefore, ScoreAfter: c.ScoreAfter,
			DecisionBefore: string(c.DecisionBefore), DecisionAfter: string(c.DecisionAfter),
		})
	}
	return resp
}

// POST /api/v1/rules/simulate
func (h *handlers) simulate(w http.ResponseWriter, r *http.Request) {
	var req simulateRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	sim, err := h.svc.Simulate(r.Context(), req.input())
	if err != nil {
		h.fail(w, r, err)
		return
	}
	// Read only: no business metric moves.
	httpx.WriteJSON(w, http.StatusOK, toSimulateResponse(sim))
}
