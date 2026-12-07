package domain

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// ReceiptStatus tracks a cash receipt from upload to verdict.
//
//	awaiting_upload -> verified | mismatch | unreadable   (OCR result)
//	unreadable      -> awaiting_upload                    (upload again)
type ReceiptStatus string

const (
	ReceiptAwaitingUpload ReceiptStatus = "awaiting_upload"
	ReceiptVerified       ReceiptStatus = "verified"
	ReceiptMismatch       ReceiptStatus = "mismatch"
	ReceiptUnreadable     ReceiptStatus = "unreadable"
)

// Mismatch codes explain why a receipt does not confirm the transaction.
const (
	MismatchAmount       = "amount_mismatch"
	MismatchCurrency     = "currency_mismatch"
	MismatchDate         = "date_mismatch"
	MismatchFiscalSign   = "fiscal_sign_missing"
	MismatchSellerBINBad = "seller_bin_invalid"
)

// ReceiptDateTolerance is how far the time printed on the receipt may be
// from the transaction time; terminals and banks are not always in sync.
const ReceiptDateTolerance = 24 * time.Hour

// Receipt errors.
var (
	ErrReceiptNotFound       = errors.New("receipt not found")
	ErrReceiptExists         = errors.New("a receipt for this transaction is already being processed or was checked")
	ErrReceiptNotPurchase    = errors.New("only purchases have cash receipts")
	ErrReceiptAlreadyDecided = errors.New("receipt result was already recorded")
)

// Allowed upload formats; Vision OCR reads all three.
var receiptContentTypes = map[string]string{
	"image/jpeg":      ".jpg",
	"image/png":       ".png",
	"application/pdf": ".pdf",
}

// Receipt is a photo or scan of a cash receipt that should confirm a purchase.
type Receipt struct {
	id            ID
	transactionID ID
	objectKey     string
	contentType   string
	status        ReceiptStatus
	extracted     ReceiptData
	mismatches    []string
	createdAt     time.Time
	updatedAt     time.Time
	processedAt   time.Time
}

// ReceiptData is what OCR read from the receipt. Zero values mean "not found".
type ReceiptData struct {
	Total        Money
	HasTotal     bool
	IssuedAt     time.Time
	FiscalSign   string // ФП: proves the receipt was registered with the tax service
	SellerBIN    string // БИН/ИИН of the seller, 12 digits
	MerchantName string
}

// NewReceipt starts a receipt for a purchase; the file is uploaded next.
func NewReceipt(id ID, t *Transaction, contentType string, now time.Time) (*Receipt, error) {
	if t.Kind() != KindPurchase {
		return nil, ErrReceiptNotPurchase
	}
	r := &Receipt{id: id, transactionID: t.ID(), createdAt: normaliseTime(now)}
	if err := r.startUpload(contentType, now); err != nil {
		return nil, err
	}
	return r, nil
}

// RestartUpload lets the client upload a new file after an unreadable
// photo, or ask for a fresh link before the first upload arrived.
func (r *Receipt) RestartUpload(contentType string, now time.Time) error {
	if r.status != ReceiptAwaitingUpload && r.status != ReceiptUnreadable {
		return ErrReceiptExists
	}
	return r.startUpload(contentType, now)
}

func (r *Receipt) startUpload(contentType string, now time.Time) error {
	ext, ok := receiptContentTypes[strings.ToLower(strings.TrimSpace(contentType))]
	if !ok {
		return invalid("content_type", "must be image/jpeg, image/png or application/pdf")
	}
	r.contentType = strings.ToLower(strings.TrimSpace(contentType))
	// A new key per attempt: the storage trigger fires once per object and
	// an old, unreadable photo is never mistaken for the new one.
	r.objectKey = "receipts/" + string(r.transactionID) + "/" + string(r.id) + "-" +
		uuid.NewString()[:8] + ext
	r.status = ReceiptAwaitingUpload
	r.extracted = ReceiptData{}
	r.mismatches = nil
	r.processedAt = time.Time{}
	r.updatedAt = normaliseTime(now)
	return nil
}

// RecordUnreadable stores that OCR could not read the receipt.
func (r *Receipt) RecordUnreadable(objectKey string, now time.Time) error {
	if err := r.checkResult(objectKey); err != nil {
		return err
	}
	r.status = ReceiptUnreadable
	r.processedAt = normaliseTime(now)
	r.updatedAt = r.processedAt
	return nil
}

// Verify compares what OCR read with the transaction it should confirm and
// records the verdict. This rule lives here, not in the Cloud Function, so
// the bank's definition of "a matching receipt" has a single owner.
func (r *Receipt) Verify(objectKey string, data ReceiptData, t *Transaction, now time.Time) error {
	if err := r.checkResult(objectKey); err != nil {
		return err
	}
	if t.ID() != r.transactionID {
		return errors.New("receipt belongs to another transaction")
	}
	if !data.HasTotal {
		// Without a total there is nothing to compare: treat as unreadable.
		return r.RecordUnreadable(objectKey, now)
	}
	if n := utf8.RuneCountInString(data.MerchantName); n > 200 {
		return invalid("merchant_name", "must be at most 200 characters")
	}

	var mismatches []string
	switch {
	case data.Total.Currency() != t.Amount().Currency():
		mismatches = append(mismatches, MismatchCurrency)
	case data.Total.Minor() != t.Amount().Minor():
		mismatches = append(mismatches, MismatchAmount)
	}
	if !data.IssuedAt.IsZero() {
		diff := data.IssuedAt.Sub(t.CreatedAt())
		if diff < -ReceiptDateTolerance || diff > ReceiptDateTolerance {
			mismatches = append(mismatches, MismatchDate)
		}
	}
	data.FiscalSign = strings.TrimSpace(data.FiscalSign)
	if !validFiscalSign(data.FiscalSign) {
		mismatches = append(mismatches, MismatchFiscalSign)
	}
	if data.SellerBIN != "" && !ValidBIN(data.SellerBIN) {
		mismatches = append(mismatches, MismatchSellerBINBad)
	}

	r.extracted = data
	r.mismatches = mismatches
	r.status = ReceiptVerified
	if len(mismatches) > 0 {
		r.status = ReceiptMismatch
	}
	r.processedAt = normaliseTime(now)
	r.updatedAt = r.processedAt
	return nil
}

func (r *Receipt) checkResult(objectKey string) error {
	if r.status != ReceiptAwaitingUpload {
		return ErrReceiptAlreadyDecided
	}
	if objectKey != r.objectKey {
		// A result for an older upload attempt arrived late: ignore it.
		return invalid("object_key", "does not match the current upload")
	}
	return nil
}

// validFiscalSign accepts 6 to 20 digits.
func validFiscalSign(s string) bool {
	return len(s) >= 6 && len(s) <= 20 && digits(s)
}

// ValidBIN checks a 12-digit Kazakhstan BIN/IIN; both use the same checksum.
func ValidBIN(s string) bool {
	if len(s) != 12 || !digits(s) {
		return false
	}
	sum := func(weights [11]int) int {
		total := 0
		for i, w := range weights {
			total += int(s[i]-'0') * w
		}
		return total % 11
	}
	c := sum([11]int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11})
	if c == 10 {
		c = sum([11]int{3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2})
	}
	return c < 10 && c == int(s[11]-'0')
}

func (r *Receipt) ID() ID                 { return r.id }
func (r *Receipt) TransactionID() ID      { return r.transactionID }
func (r *Receipt) ObjectKey() string      { return r.objectKey }
func (r *Receipt) ContentType() string    { return r.contentType }
func (r *Receipt) Status() ReceiptStatus  { return r.status }
func (r *Receipt) Extracted() ReceiptData { return r.extracted }
func (r *Receipt) Mismatches() []string   { return append([]string(nil), r.mismatches...) }
func (r *Receipt) CreatedAt() time.Time   { return r.createdAt }
func (r *Receipt) UpdatedAt() time.Time   { return r.updatedAt }
func (r *Receipt) ProcessedAt() time.Time { return r.processedAt }
func (r *Receipt) IsUploaded() bool       { return r.status != ReceiptAwaitingUpload }

// RestoreReceiptParams carries stored values back into a Receipt.
type RestoreReceiptParams struct {
	ID, TransactionID      ID
	ObjectKey, ContentType string
	Status                 ReceiptStatus
	Extracted              ReceiptData
	Mismatches             []string
	CreatedAt, UpdatedAt   time.Time
	ProcessedAt            time.Time
}

// RestoreReceipt rebuilds a stored receipt.
func RestoreReceipt(p RestoreReceiptParams) *Receipt {
	return &Receipt{
		id: p.ID, transactionID: p.TransactionID, objectKey: p.ObjectKey, contentType: p.ContentType,
		status: p.Status, extracted: p.Extracted, mismatches: p.Mismatches,
		createdAt: p.CreatedAt.UTC(), updatedAt: p.UpdatedAt.UTC(), processedAt: p.ProcessedAt,
	}
}

// ReceiptRepository stores receipts, at most one per transaction.
type ReceiptRepository interface {
	// Create returns ErrReceiptExists if the transaction already has one.
	Create(ctx context.Context, r *Receipt) error
	// Get and GetByTransaction return ErrReceiptNotFound when there is none.
	Get(ctx context.Context, id ID) (*Receipt, error)
	GetByTransaction(ctx context.Context, transactionID ID) (*Receipt, error)
	// Update loads, locks, changes and saves one receipt atomically.
	Update(ctx context.Context, id ID, change func(*Receipt) error) (*Receipt, error)
}

// ObjectStorage signs short-lived links to private files in Object Storage,
// so files never pass through the service and buckets stay private.
type ObjectStorage interface {
	PresignUpload(ctx context.Context, key, contentType string, ttl time.Duration) (url string, err error)
	PresignDownload(ctx context.Context, key string, ttl time.Duration) (url string, err error)
}
