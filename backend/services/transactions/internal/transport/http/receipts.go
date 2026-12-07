package http

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpx"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

type receiptHandlers struct {
	svc *app.ReceiptService
	log *slog.Logger
	bm  *businessMetrics
}

type uploadRequest struct {
	ContentType string `json:"content_type"`
}

type resultRequest struct {
	ObjectKey    string    `json:"object_key"`
	Readable     bool      `json:"readable"`
	Total        string    `json:"total"`
	Currency     string    `json:"currency"`
	IssuedAt     time.Time `json:"issued_at"`
	FiscalSign   string    `json:"fiscal_sign"`
	SellerBIN    string    `json:"seller_bin"`
	MerchantName string    `json:"merchant_name"`
}

type extractedResponse struct {
	Total        *moneyResponse `json:"total,omitempty"`
	IssuedAt     *time.Time     `json:"issued_at,omitempty"`
	FiscalSign   string         `json:"fiscal_sign,omitempty"`
	SellerBIN    string         `json:"seller_bin,omitempty"`
	MerchantName string         `json:"merchant_name,omitempty"`
}

type receiptResponse struct {
	ID            string             `json:"id"`
	TransactionID string             `json:"transaction_id"`
	Status        string             `json:"status"`
	ObjectKey     string             `json:"object_key"`
	ContentType   string             `json:"content_type"`
	Extracted     *extractedResponse `json:"extracted,omitempty"`
	Mismatches    []string           `json:"mismatches"`
	CreatedAt     time.Time          `json:"created_at"`
	UpdatedAt     time.Time          `json:"updated_at"`
	ProcessedAt   *time.Time         `json:"processed_at,omitempty"`
}

type uploadResponse struct {
	Receipt receiptResponse `json:"receipt"`
	Upload  struct {
		Method    string            `json:"method"`
		URL       string            `json:"url"`
		Headers   map[string]string `json:"headers"`
		ExpiresAt time.Time         `json:"expires_at"`
	} `json:"upload"`
}

type receiptViewResponse struct {
	receiptResponse
	DownloadURL       string     `json:"download_url,omitempty"`
	DownloadExpiresAt *time.Time `json:"download_expires_at,omitempty"`
}

func toReceiptResponse(r *domain.Receipt) receiptResponse {
	resp := receiptResponse{
		ID: string(r.ID()), TransactionID: string(r.TransactionID()), Status: string(r.Status()),
		ObjectKey: r.ObjectKey(), ContentType: r.ContentType(), Mismatches: r.Mismatches(),
		CreatedAt: r.CreatedAt(), UpdatedAt: r.UpdatedAt(),
	}
	if resp.Mismatches == nil {
		resp.Mismatches = []string{}
	}
	if p := r.ProcessedAt(); !p.IsZero() {
		resp.ProcessedAt = &p
	}
	if d := r.Extracted(); d.HasTotal || d.FiscalSign != "" || d.MerchantName != "" {
		e := &extractedResponse{FiscalSign: d.FiscalSign, SellerBIN: d.SellerBIN, MerchantName: d.MerchantName}
		if d.HasTotal {
			e.Total = &moneyResponse{Amount: d.Total.Amount(), Currency: string(d.Total.Currency())}
		}
		if !d.IssuedAt.IsZero() {
			e.IssuedAt = &d.IssuedAt
		}
		resp.Extracted = e
	}
	return resp
}

// POST /api/v1/transactions/{id}/receipts
func (h *receiptHandlers) requestUpload(w http.ResponseWriter, r *http.Request) {
	var req uploadRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ticket, err := h.svc.RequestUpload(r.Context(), r.PathValue("id"), req.ContentType)
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	var resp uploadResponse
	resp.Receipt = toReceiptResponse(ticket.Receipt)
	resp.Upload.Method = http.MethodPut
	resp.Upload.URL = ticket.UploadURL
	resp.Upload.Headers = map[string]string{"Content-Type": ticket.Receipt.ContentType()}
	resp.Upload.ExpiresAt = ticket.ExpiresAt.UTC()
	httpx.WriteJSON(w, http.StatusCreated, resp)
}

// GET /api/v1/transactions/{id}/receipt
func (h *receiptHandlers) get(w http.ResponseWriter, r *http.Request) {
	view, err := h.svc.GetReceipt(r.Context(), r.PathValue("id"))
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	resp := receiptViewResponse{receiptResponse: toReceiptResponse(view.Receipt), DownloadURL: view.DownloadURL}
	if view.DownloadURL != "" {
		exp := view.ExpiresAt.UTC()
		resp.DownloadExpiresAt = &exp
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// PUT /api/v1/receipts/{id}/result
func (h *receiptHandlers) recordResult(w http.ResponseWriter, r *http.Request) {
	var req resultRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	rc, err := h.svc.RecordResult(r.Context(), r.PathValue("id"), app.ResultInput(req))
	if err != nil {
		writeError(w, r, h.log, err)
		return
	}
	h.bm.receipts.WithLabelValues(string(rc.Status())).Inc()
	httpx.WriteJSON(w, http.StatusOK, toReceiptResponse(rc))
}
