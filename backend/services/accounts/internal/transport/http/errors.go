package http

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// conflicts are state errors: the request is valid but the account's
// current status does not allow it.
var conflicts = map[error]string{
	domain.ErrAccountClosed:    "account_closed",
	domain.ErrAlreadyBlocked:   "account_already_blocked",
	domain.ErrNotBlocked:       "account_not_blocked",
	domain.ErrCurrencyMismatch: "currency_mismatch",
	domain.ErrEmailTaken:       "email_taken",
}

// writeError maps a use-case error to an HTTP response. Unknown errors are
// logged and hidden behind a generic 500 so internals do not leak.
func writeError(w http.ResponseWriter, r *http.Request, log *slog.Logger, err error) {
	var ve *domain.ValidationError
	switch {
	case errors.As(err, &ve):
		httpx.WriteJSON(w, http.StatusUnprocessableEntity, validationBody{
			Error: validationDetail{Code: "validation_failed", Message: ve.Error(), Field: ve.Field},
		})
		return
	case errors.Is(err, domain.ErrNotFound):
		httpx.WriteError(w, http.StatusNotFound, "account_not_found", "account not found")
		return
	case errors.Is(err, domain.ErrUserNotFound):
		httpx.WriteError(w, http.StatusNotFound, "user_not_found", "user not found")
		return
	case errors.Is(err, domain.ErrInvalidCredentials):
		httpx.WriteError(w, http.StatusUnauthorized, "invalid_credentials", err.Error())
		return
	}
	for target, code := range conflicts {
		if errors.Is(err, target) {
			httpx.WriteError(w, http.StatusConflict, code, target.Error())
			return
		}
	}
	log.ErrorContext(r.Context(), "request failed",
		slog.Any("error", err),
		slog.String("request_id", httpserver.RequestIDFrom(r.Context())))
	httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
}

type validationBody struct {
	Error validationDetail `json:"error"`
}

type validationDetail struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Field   string `json:"field"`
}
