package http

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

var statuses = []struct {
	err    error
	status int
	code   string
}{
	{domain.ErrInvalidCredentials, http.StatusUnauthorized, "invalid_credentials"},
	{domain.ErrLoginLocked, http.StatusTooManyRequests, "login_locked"},
	// The token outlived the customer, e.g. after the database was reset.
	{domain.ErrCustomerNotFound, http.StatusUnauthorized, "customer_not_found"},
	{domain.ErrRecipientNotFound, http.StatusNotFound, "recipient_not_found"},
	{domain.ErrPaymentNotFound, http.StatusNotFound, "payment_not_found"},
	{domain.ErrPhoneTaken, http.StatusConflict, "phone_taken"},
	{domain.ErrInsufficientFunds, http.StatusConflict, "insufficient_funds"},
	{domain.ErrIdempotencyConflict, http.StatusConflict, "idempotency_conflict"},
}

// writeError maps a use-case error to an HTTP response. Unknown errors are
// logged and hidden behind a generic 500.
func writeError(w http.ResponseWriter, r *http.Request, log *slog.Logger, err error) {
	var ve *domain.ValidationError
	if errors.As(err, &ve) {
		httpx.WriteJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error": map[string]string{"code": "validation_failed", "message": ve.Error(), "field": ve.Field},
		})
		return
	}
	for _, s := range statuses {
		if errors.Is(err, s.err) {
			httpx.WriteError(w, s.status, s.code, s.err.Error())
			return
		}
	}
	log.ErrorContext(r.Context(), "request failed",
		slog.Any("error", err), slog.String("request_id", httpserver.RequestIDFrom(r.Context())))
	if errors.Is(err, domain.ErrAntifraudUnavailable) {
		httpx.WriteError(w, http.StatusServiceUnavailable, "antifraud_unavailable", "try again in a minute")
		return
	}
	httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
}
