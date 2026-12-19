package http

import (
	"net/http"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/monitoring"
)

type monitoringHandlers struct{ svc *monitoring.Service }

// GET /api/v1/monitoring/overview?range=15m|1h|6h|24h
func (h *monitoringHandlers) overview(w http.ResponseWriter, r *http.Request) {
	rng := r.URL.Query().Get("range")
	if rng == "" {
		rng = "1h"
	}
	if !monitoring.ValidRange(rng) {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "validation_failed", "range must be 15m, 1h, 6h or 24h")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, h.svc.Overview(r.Context(), rng))
}
