package http

import (
	"log/slog"
	"net/http"
	"strconv"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// IdempotencyKeyHeader lets a client retry a create safely.
const IdempotencyKeyHeader = "Idempotency-Key"

type handlers struct {
	svc *app.Service
	log *slog.Logger
	bm  *businessMetrics
}

// POST /api/v1/transactions
func (h *handlers) create(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	res, err := h.svc.CreateTransaction(r.Context(), app.CreateInput{
		AccountID:             req.AccountID,
		Kind:                  req.Kind,
		Amount:                req.Amount,
		Currency:              req.Currency,
		MerchantName:          req.MerchantName,
		CounterpartyAccountID: req.CounterpartyAccountID,
		Description:           req.Description,
		IdempotencyKey:        r.Header.Get(IdempotencyKeyHeader),
	})
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	if res.ScoringErr != nil {
		h.log.WarnContext(r.Context(), "scoring unavailable, transaction sent to review",
			slog.String("transaction_id", string(res.Transaction.ID())),
			slog.Any("error", res.ScoringErr),
			slog.String("request_id", httpserver.RequestIDFrom(r.Context())))
	}
	if !res.Replayed {
		t := res.Transaction
		reason := t.DeclineReason()
		if reason == "" {
			reason = t.ReviewReason()
		}
		h.bm.decisions.WithLabelValues(string(t.Status()), reason).Inc()
	}
	w.Header().Set("Location", "/api/v1/transactions/"+string(res.Transaction.ID()))
	if res.Replayed {
		w.Header().Set("Idempotency-Replayed", "true")
		httpx.WriteJSON(w, http.StatusOK, toResponse(res.Transaction))
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, toResponse(res.Transaction))
}

// GET /api/v1/transactions?account_id=&status=&limit=&offset=
func (h *handlers) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit, err := intParam(q.Get("limit"), "limit")
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	offset, err := intParam(q.Get("offset"), "offset")
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	txs, err := h.svc.ListTransactions(r.Context(), app.ListInput{
		AccountID: q.Get("account_id"), Status: q.Get("status"), Limit: limit, Offset: offset,
	})
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	if limit <= 0 {
		limit = app.DefaultPageSize
	}
	resp := listResponse{Items: make([]transactionResponse, 0, len(txs)), Limit: min(limit, app.MaxPageSize), Offset: offset}
	for _, t := range txs {
		resp.Items = append(resp.Items, toResponse(t))
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// GET /api/v1/transactions/{id}
func (h *handlers) get(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "")(h.svc.GetTransaction(r.Context(), r.PathValue("id")))
}

// POST /api/v1/transactions/{id}/approve
func (h *handlers) approve(w http.ResponseWriter, r *http.Request) {
	p, _ := auth.PrincipalFrom(r.Context())
	h.respond(w, r, "approved")(h.svc.ApproveTransaction(r.Context(), r.PathValue("id"), p.Subject))
}

// POST /api/v1/transactions/{id}/decline
func (h *handlers) decline(w http.ResponseWriter, r *http.Request) {
	var req declineRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	p, _ := auth.PrincipalFrom(r.Context())
	h.respond(w, r, "declined")(h.svc.DeclineTransaction(r.Context(), r.PathValue("id"), p.Subject, req.Reason))
}

func (h *handlers) respond(w http.ResponseWriter, r *http.Request, review string) func(*domain.Transaction, error) {
	return func(t *domain.Transaction, err error) {
		if err != nil {
			writeError(w, r, h.log, err)
			return
		}
		if review != "" {
			h.bm.reviews.WithLabelValues(review).Inc()
		}
		httpx.WriteJSON(w, http.StatusOK, toResponse(t))
	}
}

func intParam(s, name string) (int, error) {
	if s == "" {
		return 0, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0, domain.Invalid(name, "must be an integer")
	}
	return n, nil
}
