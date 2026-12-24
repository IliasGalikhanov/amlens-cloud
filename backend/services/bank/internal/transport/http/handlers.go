package http

import (
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

type handlers struct {
	svc    *app.Service
	tokens *auth.Tokens
	log    *slog.Logger
}

func caller(r *http.Request) string {
	p, _ := auth.PrincipalFrom(r.Context())
	return p.Subject
}

// POST /api/v1/register
func (h *handlers) register(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	c, err := h.svc.Register(r.Context(), app.RegisterInput{Phone: req.Phone, FullName: req.FullName, PIN: req.PIN})
	h.signIn(w, r, http.StatusCreated, c, err)
}

// POST /api/v1/login
func (h *handlers) login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	c, err := h.svc.Login(r.Context(), req.Phone, req.PIN)
	h.signIn(w, r, http.StatusOK, c, err)
}

func (h *handlers) signIn(w http.ResponseWriter, r *http.Request, status int, c *domain.Customer, err error) {
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	token, expiresAt, err := h.tokens.Issue(string(c.ID), auth.RoleCustomer)
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, status, sessionResponse{
		AccessToken: token, TokenType: "Bearer",
		ExpiresIn: int(time.Until(expiresAt).Seconds()), Customer: toCustomerResponse(c),
	})
}

// GET /api/v1/me
func (h *handlers) me(w http.ResponseWriter, r *http.Request) {
	c, err := h.svc.Customer(r.Context(), caller(r))
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, toCustomerResponse(c))
}

// POST /api/v1/recipients/lookup
func (h *handlers) findRecipient(w http.ResponseWriter, r *http.Request) {
	var req lookupRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	c, err := h.svc.FindRecipient(r.Context(), req.Phone)
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, recipientResponse{Phone: string(c.Phone), Name: c.PublicName()})
}

// POST /api/v1/transfers
func (h *handlers) transfer(w http.ResponseWriter, r *http.Request) {
	var req transferRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	h.respondPayment(w, r, http.StatusCreated)(h.svc.Transfer(r.Context(), caller(r),
		req.Phone, req.Amount, req.Description, r.Header.Get("Idempotency-Key")))
}

// POST /api/v1/purchases
func (h *handlers) purchase(w http.ResponseWriter, r *http.Request) {
	var req purchaseRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	h.respondPayment(w, r, http.StatusCreated)(h.svc.Purchase(r.Context(), caller(r),
		req.MerchantName, req.Amount, r.Header.Get("Idempotency-Key")))
}

// GET /api/v1/payments/{id}
func (h *handlers) payment(w http.ResponseWriter, r *http.Request) {
	h.respondPayment(w, r, http.StatusOK)(h.svc.Payment(r.Context(), caller(r), r.PathValue("id")))
}

// GET /api/v1/payments?limit=&offset=
func (h *handlers) payments(w http.ResponseWriter, r *http.Request) {
	limit, err := intParam(r, "limit")
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	offset, err := intParam(r, "offset")
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	items, err := h.svc.Payments(r.Context(), caller(r), limit, offset)
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	resp := paymentListResponse{Items: make([]paymentResponse, 0, len(items))}
	for _, p := range items {
		resp.Items = append(resp.Items, toPaymentResponse(p, caller(r)))
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

func (h *handlers) respondPayment(w http.ResponseWriter, r *http.Request, status int) func(*domain.Payment, error) {
	return func(p *domain.Payment, err error) {
		if err != nil {
			writeError(w, r, h.log, err)
			return
		}
		httpx.WriteJSON(w, status, toPaymentResponse(p, caller(r)))
	}
}

func intParam(r *http.Request, name string) (int, error) {
	s := r.URL.Query().Get(name)
	if s == "" {
		return 0, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0, domain.Invalid(name, "must be an integer")
	}
	return n, nil
}
