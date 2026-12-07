package http

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

type validationBody struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
		Field   string `json:"field"`
	} `json:"error"`
}

// writeError maps a use-case error to an HTTP response.
func writeError(w http.ResponseWriter, r *http.Request, log *slog.Logger, err error) {
	var ve *domain.ValidationError
	switch {
	case errors.As(err, &ve):
		var b validationBody
		b.Error.Code, b.Error.Message, b.Error.Field = "validation_failed", ve.Error(), ve.Field
		httpx.WriteJSON(w, http.StatusUnprocessableEntity, b)
	case errors.Is(err, domain.ErrNotFound):
		httpx.WriteError(w, http.StatusNotFound, "transaction_not_found", "transaction not found")
	case errors.Is(err, domain.ErrReceiptNotFound):
		httpx.WriteError(w, http.StatusNotFound, "receipt_not_found", err.Error())
	case errors.Is(err, domain.ErrReceiptExists):
		httpx.WriteError(w, http.StatusConflict, "receipt_exists", err.Error())
	case errors.Is(err, domain.ErrReceiptAlreadyDecided):
		// The OCR function treats this as "already done" and stops retrying.
		httpx.WriteError(w, http.StatusConflict, "receipt_already_processed", err.Error())
	case errors.Is(err, domain.ErrReceiptNotPurchase):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "receipt_not_allowed", err.Error())
	case errors.Is(err, domain.ErrAlreadyDecided):
		httpx.WriteError(w, http.StatusConflict, "already_decided", err.Error())
	case errors.Is(err, app.ErrIdempotencyConflict):
		httpx.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
	case errors.Is(err, domain.ErrDirectoryUnavailable):
		// Nothing was stored, so the client may safely retry.
		log.WarnContext(r.Context(), "accounts-service unavailable", slog.Any("error", err),
			slog.String("request_id", httpserver.RequestIDFrom(r.Context())))
		w.Header().Set("Retry-After", "1")
		httpx.WriteError(w, http.StatusServiceUnavailable, "dependency_unavailable", "accounts-service is unavailable, retry later")
	default:
		log.ErrorContext(r.Context(), "request failed", slog.Any("error", err),
			slog.String("request_id", httpserver.RequestIDFrom(r.Context())))
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
	}
}
