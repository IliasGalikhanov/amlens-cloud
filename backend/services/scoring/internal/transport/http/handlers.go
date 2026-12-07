package http

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

type handlers struct {
	svc *app.Service
	log *slog.Logger
	bm  *businessMetrics
}

// GET /api/v1/rules
func (h *handlers) listRules(w http.ResponseWriter, r *http.Request) {
	rules, err := h.svc.ListRules(r.Context())
	if err != nil {
		h.fail(w, r, err)
		return
	}
	items := make([]ruleResponse, 0, len(rules))
	for _, rule := range rules {
		items = append(items, toRuleResponse(rule))
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// GET /api/v1/rules/{id}
func (h *handlers) getRule(w http.ResponseWriter, r *http.Request) {
	rule, err := h.svc.GetRule(r.Context(), r.PathValue("id"))
	if err != nil {
		h.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, toRuleResponse(rule))
}

// POST /api/v1/rules
func (h *handlers) createRule(w http.ResponseWriter, r *http.Request) {
	var req ruleRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	rule, err := h.svc.CreateRule(r.Context(), app.RuleInput(req))
	if err != nil {
		h.fail(w, r, err)
		return
	}
	w.Header().Set("Location", "/api/v1/rules/"+string(rule.ID()))
	httpx.WriteJSON(w, http.StatusCreated, toRuleResponse(rule))
}

// PUT /api/v1/rules/{id}
func (h *handlers) updateRule(w http.ResponseWriter, r *http.Request) {
	var req ruleRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	rule, err := h.svc.UpdateRule(r.Context(), r.PathValue("id"), app.RuleInput(req))
	if err != nil {
		h.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, toRuleResponse(rule))
}

// POST /api/v1/evaluations
func (h *handlers) evaluate(w http.ResponseWriter, r *http.Request) {
	var req evaluateRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ev, err := h.svc.Evaluate(r.Context(), app.EvaluateInput(req))
	if err != nil {
		h.fail(w, r, err)
		return
	}
	h.bm.evaluations.WithLabelValues(string(ev.Decision)).Inc()
	for _, hit := range ev.Hits {
		h.bm.ruleHits.WithLabelValues(string(hit.Kind), hit.RuleName).Inc()
	}
	httpx.WriteJSON(w, http.StatusOK, toEvaluationResponse(ev))
}

// GET /api/v1/evaluations/{transaction_id}
func (h *handlers) getEvaluation(w http.ResponseWriter, r *http.Request) {
	ev, err := h.svc.GetEvaluation(r.Context(), r.PathValue("transaction_id"))
	if err != nil {
		h.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, toEvaluationResponse(ev))
}

// GET /api/v1/policy
func (h *handlers) policy(w http.ResponseWriter, _ *http.Request) {
	p := h.svc.Policy()
	httpx.WriteJSON(w, http.StatusOK, policyResponse{ReviewAt: p.ReviewAt, DeclineAt: p.DeclineAt, MaxScore: domain.MaxScore})
}

func (h *handlers) fail(w http.ResponseWriter, r *http.Request, err error) {
	var ve *domain.ValidationError
	switch {
	case errors.As(err, &ve):
		httpx.WriteJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": map[string]string{
			"code": "validation_failed", "message": ve.Error(), "field": ve.Field,
		}})
	case errors.Is(err, domain.ErrRuleNotFound):
		httpx.WriteError(w, http.StatusNotFound, "rule_not_found", err.Error())
	case errors.Is(err, domain.ErrEvaluationNotFound):
		httpx.WriteError(w, http.StatusNotFound, "evaluation_not_found", err.Error())
	case errors.Is(err, domain.ErrRuleNameTaken):
		httpx.WriteError(w, http.StatusConflict, "rule_name_taken", err.Error())
	default:
		h.log.ErrorContext(r.Context(), "request failed", slog.Any("error", err),
			slog.String("request_id", httpserver.RequestIDFrom(r.Context())))
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
	}
}
