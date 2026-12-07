package http

import (
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type loginResponse struct {
	AccessToken string       `json:"access_token"`
	TokenType   string       `json:"token_type"`
	ExpiresIn   int          `json:"expires_in"`
	ExpiresAt   time.Time    `json:"expires_at"`
	User        userResponse `json:"user"`
}

type createUserRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Role     string `json:"role"`
}

type userResponse struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"created_at"`
}

func toUserResponse(u *domain.User) userResponse {
	return userResponse{ID: string(u.ID()), Email: u.Email(), Role: string(u.Role()), CreatedAt: u.CreatedAt()}
}

type authHandlers struct {
	svc *app.AuthService
	log *slog.Logger
	bm  *businessMetrics
}

// POST /api/v1/auth/login
func (h *authHandlers) login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	res, err := h.svc.Login(r.Context(), req.Email, req.Password)
	if errors.Is(err, domain.ErrInvalidCredentials) {
		h.bm.logins.WithLabelValues("failure").Inc()
	}
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	h.bm.logins.WithLabelValues("success").Inc()
	// Tokens must not be cached by proxies or the browser.
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, loginResponse{
		AccessToken: res.Token,
		TokenType:   "Bearer",
		ExpiresIn:   int(time.Until(res.ExpiresAt).Seconds()),
		ExpiresAt:   res.ExpiresAt.UTC(),
		User:        toUserResponse(res.User),
	})
}

// GET /api/v1/auth/me
func (h *authHandlers) me(w http.ResponseWriter, r *http.Request) {
	p, _ := auth.PrincipalFrom(r.Context())
	u, err := h.svc.CurrentUser(r.Context(), p.Subject)
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, toUserResponse(u))
}

// POST /api/v1/users
func (h *authHandlers) createUser(w http.ResponseWriter, r *http.Request) {
	var req createUserRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	u, err := h.svc.CreateUser(r.Context(), app.CreateUserInput{Email: req.Email, Password: req.Password, Role: req.Role})
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, toUserResponse(u))
}
