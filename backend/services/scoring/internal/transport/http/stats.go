package http

import (
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
)

type decisionCounts struct {
	Approve int `json:"approve"`
	Review  int `json:"review"`
	Decline int `json:"decline"`
}

type ruleStatItem struct {
	RuleID     string         `json:"rule_id"`
	Name       string         `json:"name"`
	Kind       string         `json:"kind"`
	Enabled    bool           `json:"enabled"`
	Hits       int            `json:"hits"`
	Points     int            `json:"points"`
	ByDecision decisionCounts `json:"by_decision"`
}

type ruleStatsResponse struct {
	Evaluations int            `json:"evaluations"`
	Items       []ruleStatItem `json:"items"`
}

// GET /api/v1/rules/stats?from=&to=
func (h *handlers) ruleStats(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	res, err := h.svc.RuleStats(r.Context(), q.Get("from"), q.Get("to"))
	if err != nil {
		h.fail(w, r, err)
		return
	}
	resp := ruleStatsResponse{Evaluations: res.Evaluations, Items: make([]ruleStatItem, 0, len(res.Items))}
	for _, s := range res.Items {
		resp.Items = append(resp.Items, ruleStatItem{
			RuleID: string(s.Rule.ID()), Name: s.Rule.Name(), Kind: string(s.Rule.Kind()), Enabled: s.Rule.Enabled(),
			Hits: s.Hits, Points: s.Points, ByDecision: decisionCounts(s.ByDecision),
		})
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}
