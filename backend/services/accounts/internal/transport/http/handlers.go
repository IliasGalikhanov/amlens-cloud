package http

import (
	"log/slog"
	"net/http"
	"strconv"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

type handlers struct {
	svc *app.Service
	log *slog.Logger
	bm  *businessMetrics
}

// POST /api/v1/accounts
func (h *handlers) openAccount(w http.ResponseWriter, r *http.Request) {
	var req openAccountRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	a, err := h.svc.OpenAccount(r.Context(), app.OpenAccountInput{
		HolderName: req.HolderName,
		HolderIIN:  req.HolderIIN,
		Currency:   req.Currency,
		DailyLimit: req.DailyLimit,
	})
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	h.bm.actions.WithLabelValues("open").Inc()
	w.Header().Set("Location", "/api/v1/accounts/"+string(a.ID()))
	httpx.WriteJSON(w, http.StatusCreated, toAccountResponse(a))
}

// GET /api/v1/accounts?status=&holder_iin=&limit=&offset=
func (h *handlers) listAccounts(w http.ResponseWriter, r *http.Request) {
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
	in := app.ListAccountsInput{Status: q.Get("status"), HolderIIN: q.Get("holder_iin"), Limit: limit, Offset: offset}
	accounts, err := h.svc.ListAccounts(r.Context(), in)
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	resp := accountListResponse{Items: make([]accountResponse, 0, len(accounts)), Limit: limit, Offset: offset}
	if resp.Limit <= 0 {
		resp.Limit = app.DefaultPageSize
	}
	resp.Limit = min(resp.Limit, app.MaxPageSize)
	for _, a := range accounts {
		resp.Items = append(resp.Items, toAccountResponse(a))
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// GET /api/v1/accounts/{id}
func (h *handlers) getAccount(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "")(h.svc.GetAccount(r.Context(), r.PathValue("id")))
}

// POST /api/v1/accounts/{id}/block
func (h *handlers) blockAccount(w http.ResponseWriter, r *http.Request) {
	var req blockAccountRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	h.respond(w, r, "block")(h.svc.BlockAccount(r.Context(), r.PathValue("id"), req.Reason))
}

// POST /api/v1/accounts/{id}/unblock
func (h *handlers) unblockAccount(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "unblock")(h.svc.UnblockAccount(r.Context(), r.PathValue("id")))
}

// POST /api/v1/accounts/{id}/close
func (h *handlers) closeAccount(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "close")(h.svc.CloseAccount(r.Context(), r.PathValue("id")))
}

// PUT /api/v1/accounts/{id}/daily-limit
func (h *handlers) changeDailyLimit(w http.ResponseWriter, r *http.Request) {
	var req changeDailyLimitRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	h.respond(w, r, "change_limit")(h.svc.ChangeDailyLimit(r.Context(), r.PathValue("id"), req.Amount))
}

// respond writes one account or the error; action, if set, is counted.
func (h *handlers) respond(w http.ResponseWriter, r *http.Request, action string) func(*domain.Account, error) {
	return func(a *domain.Account, err error) {
		if err != nil {
			writeError(w, r, h.log, err)
			return
		}
		if action != "" {
			h.bm.actions.WithLabelValues(action).Inc()
		}
		httpx.WriteJSON(w, http.StatusOK, toAccountResponse(a))
	}
}

func intParam(s, name string) (int, error) {
	if s == "" {
		return 0, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0, &domain.ValidationError{Field: name, Reason: "must be an integer"}
	}
	return n, nil
}
