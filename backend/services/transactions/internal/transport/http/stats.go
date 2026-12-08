package http

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

type statsHandlers struct {
	svc *app.StatsService
	log *slog.Logger
}

func windowOf(r *http.Request) app.WindowInput {
	q := r.URL.Query()
	return app.WindowInput{From: q.Get("from"), To: q.Get("to")}
}

// GET /api/v1/stats/summary?from=&to=
func (h *statsHandlers) summary(w http.ResponseWriter, r *http.Request) {
	s, err := h.svc.Summary(r.Context(), windowOf(r))
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, summaryResponse{
		From: s.Window.From, To: s.Window.To,
		Current: toTotals(s.Current), Previous: toTotals(s.Previous),
		Waiting: waitingResponse{Count: s.Waiting.Count, OldestCreatedAt: s.Waiting.Oldest},
	})
}

// GET /api/v1/stats/activity?from=&to=&bucket=hour|day
func (h *statsHandlers) activity(w http.ResponseWriter, r *http.Request) {
	a, err := h.svc.Activity(r.Context(), windowOf(r), r.URL.Query().Get("bucket"))
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	resp := activityResponse{Bucket: string(a.Bucket), TimeZone: h.svc.TimeZone(), Items: make([]activityItem, 0, len(a.Items))}
	for _, b := range a.Items {
		resp.Items = append(resp.Items, activityItem{Start: b.Start, Total: b.ByStatus.Total(), ByStatus: toStatusCounts(b.ByStatus)})
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// GET /api/v1/stats/scores?from=&to=&width=5|10|20
func (h *statsHandlers) scores(w http.ResponseWriter, r *http.Request) {
	s, err := h.svc.Scores(r.Context(), windowOf(r), r.URL.Query().Get("width"))
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	resp := scoresResponse{Bins: make([]scoreBin, 0, len(s.Bins)), Unscored: s.Unscored}
	for _, b := range s.Bins {
		resp.Bins = append(resp.Bins, scoreBin(b))
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// GET /api/v1/stats/heatmap?from=&to=
func (h *statsHandlers) heatmap(w http.ResponseWriter, r *http.Request) {
	cells, err := h.svc.Heatmap(r.Context(), windowOf(r))
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	resp := heatmapResponse{TimeZone: h.svc.TimeZone(), Cells: make([]heatCell, 0, len(cells))}
	for _, c := range cells {
		resp.Cells = append(resp.Cells, heatCell(c))
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

type statusCounts struct {
	Pending  int `json:"pending"`
	Review   int `json:"review"`
	Approved int `json:"approved"`
	Declined int `json:"declined"`
}

func toStatusCounts(c domain.StatusCounts) statusCounts {
	return statusCounts{Pending: c.Pending, Review: c.Review, Approved: c.Approved, Declined: c.Declined}
}

type windowTotals struct {
	Total    int             `json:"total"`
	ByStatus statusCounts    `json:"by_status"`
	AtRisk   []moneyResponse `json:"at_risk"`
}

func toTotals(t domain.WindowTotals) windowTotals {
	out := windowTotals{Total: t.ByStatus.Total(), ByStatus: toStatusCounts(t.ByStatus), AtRisk: make([]moneyResponse, 0, len(t.AtRisk))}
	for _, s := range t.AtRisk {
		out.AtRisk = append(out.AtRisk, moneyResponse{Amount: s.Amount(), Currency: string(s.Currency)})
	}
	return out
}

type waitingResponse struct {
	Count           int        `json:"count"`
	OldestCreatedAt *time.Time `json:"oldest_created_at"`
}

type summaryResponse struct {
	From     time.Time       `json:"from"`
	To       time.Time       `json:"to"`
	Current  windowTotals    `json:"current"`
	Previous windowTotals    `json:"previous"`
	Waiting  waitingResponse `json:"waiting"`
}

type activityItem struct {
	Start    time.Time    `json:"start"`
	Total    int          `json:"total"`
	ByStatus statusCounts `json:"by_status"`
}

type activityResponse struct {
	Bucket   string         `json:"bucket"`
	TimeZone string         `json:"time_zone"`
	Items    []activityItem `json:"items"`
}

type scoreBin struct {
	From  int `json:"from"`
	To    int `json:"to"`
	Count int `json:"count"`
}

type scoresResponse struct {
	Bins     []scoreBin `json:"bins"`
	Unscored int        `json:"unscored"`
}

type heatCell struct {
	Weekday int `json:"weekday"`
	Hour    int `json:"hour"`
	Count   int `json:"count"`
	Flagged int `json:"flagged"`
}

type heatmapResponse struct {
	TimeZone string     `json:"time_zone"`
	Cells    []heatCell `json:"cells"`
}
