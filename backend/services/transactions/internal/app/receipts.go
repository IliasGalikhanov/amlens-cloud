package app

import (
	"context"
	"errors"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// ReceiptService runs the cash-receipt use cases: hand out upload links,
// show receipts to analysts, and record what OCR read.
type ReceiptService struct {
	transactions domain.Repository
	receipts     domain.ReceiptRepository
	storage      domain.ObjectStorage
	uploadTTL    time.Duration
	downloadTTL  time.Duration
	now          func() time.Time
	newID        func() domain.ID
}

// ReceiptConfig sets how long signed links stay valid.
type ReceiptConfig struct {
	UploadTTL   time.Duration
	DownloadTTL time.Duration
}

// NewReceiptService creates the service.
func NewReceiptService(txs domain.Repository, receipts domain.ReceiptRepository, storage domain.ObjectStorage, cfg ReceiptConfig) *ReceiptService {
	return &ReceiptService{
		transactions: txs, receipts: receipts, storage: storage,
		uploadTTL: cfg.UploadTTL, downloadTTL: cfg.DownloadTTL,
		now: time.Now, newID: domain.NewID,
	}
}

// UploadTicket tells the client where to PUT the file.
type UploadTicket struct {
	Receipt   *domain.Receipt
	UploadURL string
	ExpiresAt time.Time
}

// RequestUpload prepares a receipt for a purchase and signs an upload link.
// Asking again before the file arrives, or after an unreadable photo,
// gives a new link and a new object key.
func (s *ReceiptService) RequestUpload(ctx context.Context, transactionID, contentType string) (UploadTicket, error) {
	t, err := s.transaction(ctx, transactionID)
	if err != nil {
		return UploadTicket{}, err
	}
	now := s.now()

	r, err := s.receipts.GetByTransaction(ctx, t.ID())
	switch {
	case errors.Is(err, domain.ErrReceiptNotFound):
		r, err = domain.NewReceipt(s.newID(), t, contentType, now)
		if err != nil {
			return UploadTicket{}, err
		}
		if err := s.receipts.Create(ctx, r); err != nil {
			return UploadTicket{}, err
		}
	case err != nil:
		return UploadTicket{}, err
	default:
		r, err = s.receipts.Update(ctx, r.ID(), func(r *domain.Receipt) error { return r.RestartUpload(contentType, now) })
		if err != nil {
			return UploadTicket{}, err
		}
	}

	url, err := s.storage.PresignUpload(ctx, r.ObjectKey(), r.ContentType(), s.uploadTTL)
	if err != nil {
		return UploadTicket{}, err
	}
	return UploadTicket{Receipt: r, UploadURL: url, ExpiresAt: now.Add(s.uploadTTL)}, nil
}

// ReceiptView is a receipt with a short-lived link to the file.
type ReceiptView struct {
	Receipt     *domain.Receipt
	DownloadURL string // empty until the file was processed
	ExpiresAt   time.Time
}

// GetReceipt returns the receipt of a transaction.
func (s *ReceiptService) GetReceipt(ctx context.Context, transactionID string) (ReceiptView, error) {
	id, err := domain.ParseID(transactionID, "id")
	if err != nil {
		return ReceiptView{}, domain.ErrReceiptNotFound
	}
	r, err := s.receipts.GetByTransaction(ctx, id)
	if err != nil {
		return ReceiptView{}, err
	}
	view := ReceiptView{Receipt: r}
	if r.IsUploaded() {
		if view.DownloadURL, err = s.storage.PresignDownload(ctx, r.ObjectKey(), s.downloadTTL); err != nil {
			return ReceiptView{}, err
		}
		view.ExpiresAt = s.now().Add(s.downloadTTL)
	}
	return view, nil
}

// ResultInput is what the OCR function reports.
type ResultInput struct {
	ObjectKey    string
	Readable     bool
	Total        string
	Currency     string
	IssuedAt     time.Time
	FiscalSign   string
	SellerBIN    string
	MerchantName string
}

// RecordResult stores the OCR result and checks the receipt against its
// transaction.
func (s *ReceiptService) RecordResult(ctx context.Context, receiptID string, in ResultInput) (*domain.Receipt, error) {
	id, err := domain.ParseID(receiptID, "id")
	if err != nil {
		return nil, domain.ErrReceiptNotFound
	}
	data := domain.ReceiptData{
		IssuedAt: in.IssuedAt.UTC(), FiscalSign: in.FiscalSign,
		SellerBIN: in.SellerBIN, MerchantName: in.MerchantName,
	}
	if in.Readable && in.Total != "" {
		currency, err := domain.ParseCurrency(in.Currency)
		if err != nil {
			return nil, err
		}
		if data.Total, err = domain.ParseMoney(in.Total, currency); err != nil {
			return nil, fieldError(err, "total")
		}
		data.HasTotal = true
	}

	r, err := s.receipts.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	t, err := s.transactions.Get(ctx, r.TransactionID())
	if err != nil {
		return nil, err
	}
	now := s.now()
	return s.receipts.Update(ctx, id, func(r *domain.Receipt) error {
		if !in.Readable {
			return r.RecordUnreadable(in.ObjectKey, now)
		}
		return r.Verify(in.ObjectKey, data, t, now)
	})
}

func (s *ReceiptService) transaction(ctx context.Context, id string) (*domain.Transaction, error) {
	txID, err := domain.ParseID(id, "id")
	if err != nil {
		return nil, domain.ErrNotFound
	}
	return s.transactions.Get(ctx, txID)
}

// fieldError renames the field of a validation error.
func fieldError(err error, field string) error {
	var ve *domain.ValidationError
	if errors.As(err, &ve) {
		return &domain.ValidationError{Field: field, Reason: ve.Reason}
	}
	return err
}
