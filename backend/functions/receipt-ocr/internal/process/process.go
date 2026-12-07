package process

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/receipt"
	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/report"
	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/yc"
)

// Storage reads uploads and writes processed results.
type Storage interface {
	Get(ctx context.Context, bucket, key string, maxBytes int64) ([]byte, error)
	Put(ctx context.Context, bucket, key, contentType string, data []byte) error
}

// Recognizer turns an image into text.
type Recognizer interface {
	Recognize(ctx context.Context, image []byte, mimeType string) (string, error)
}

// Reporter delivers the result to transactions-service.
type Reporter interface {
	Send(ctx context.Context, receiptID string, r report.Result) (report.Outcome, string, error)
}

// Processor handles receipt files.
type Processor struct {
	Storage         Storage
	OCR             Recognizer
	Reporter        Reporter
	ProcessedBucket string
	Zone            *time.Location
	Log             *slog.Logger
	Now             func() time.Time
}

// Handle processes every object in the event. A returned error asks the
// trigger to deliver the event again; it is returned only when a retry can
// help (network, throttling, server errors). Reporting is idempotent, so
// objects that already succeeded are harmless to process again.
func (p *Processor) Handle(ctx context.Context, e Event) error {
	var retry error
	for _, m := range e.Messages {
		err := p.Object(ctx, m.Details.BucketID, m.Details.ObjectID)
		if err != nil {
			p.Log.ErrorContext(ctx, "receipt processing failed, will retry",
				slog.String("object_key", m.Details.ObjectID), slog.Any("error", err))
			retry = errors.Join(retry, err)
		}
	}
	return retry
}

// processed is what is kept in the processed-data bucket: the full OCR
// text next to what was parsed from it, for audits and parser fixes.
type processed struct {
	ObjectKey   string         `json:"object_key"`
	ReceiptID   string         `json:"receipt_id"`
	Readable    bool           `json:"readable"`
	Reason      string         `json:"reason,omitempty"`
	Fields      receipt.Fields `json:"fields"`
	FullText    string         `json:"full_text"`
	ProcessedAt time.Time      `json:"processed_at"`
}

// Object processes one uploaded file.
func (p *Processor) Object(ctx context.Context, bucket, key string) error {
	log := p.Log.With(slog.String("object_key", key))
	receiptID, mimeType, ok := ParseKey(key)
	if !ok {
		log.WarnContext(ctx, "not a receipt upload, skipped", slog.String("bucket", bucket))
		return nil
	}
	log = log.With(slog.String("receipt_id", receiptID))

	out := processed{ObjectKey: key, ReceiptID: receiptID, ProcessedAt: p.now().UTC()}

	image, err := p.Storage.Get(ctx, bucket, key, yc.MaxImageBytes)
	var he *yc.HTTPError
	switch {
	case errors.Is(err, yc.ErrTooLarge):
		out.Reason = "file larger than 10 MB"
	case errors.As(err, &he) && he.Status == http.StatusNotFound:
		log.WarnContext(ctx, "object is gone, skipped")
		return nil
	case err != nil:
		return fmt.Errorf("read upload: %w", err)
	default:
		text, err := p.OCR.Recognize(ctx, image, mimeType)
		switch {
		case errors.As(err, &he) && !he.Temporary():
			// Vision refused the file (corrupt image, wrong format).
			out.Reason = "vision rejected the file: " + he.Error()
		case err != nil:
			return fmt.Errorf("ocr: %w", err)
		default:
			out.FullText = text
			out.Fields = receipt.Parse(text, p.Zone)
			out.Readable = out.Fields.Readable()
			if !out.Readable {
				out.Reason = "no total found in the text"
			}
		}
	}

	p.saveProcessed(ctx, log, out)

	outcome, status, err := p.Reporter.Send(ctx, receiptID, toResult(key, out))
	switch {
	case errors.Is(err, report.ErrRetry):
		return err
	case outcome == report.Rejected:
		// Retrying cannot fix it; the ERROR line makes it visible in Cloud Logging.
		log.ErrorContext(ctx, "result rejected by transactions-service", slog.Any("error", err))
		return nil
	case err != nil:
		return err
	case outcome == report.AlreadyDone:
		log.InfoContext(ctx, "receipt was already processed")
	default:
		log.InfoContext(ctx, "receipt processed",
			slog.String("status", status), slog.Bool("readable", out.Readable), slog.String("reason", out.Reason))
	}
	return nil
}

func (p *Processor) saveProcessed(ctx context.Context, log *slog.Logger, out processed) {
	if p.ProcessedBucket == "" {
		return
	}
	data, _ := json.MarshalIndent(out, "", "  ")
	if err := p.Storage.Put(ctx, p.ProcessedBucket, out.ObjectKey+".json", "application/json", data); err != nil {
		// The verdict matters more than the archive copy: log and go on.
		log.WarnContext(ctx, "could not save OCR result to processed bucket", slog.Any("error", err))
	}
}

func toResult(key string, out processed) report.Result {
	r := report.Result{ObjectKey: key, Readable: out.Readable}
	if !out.Readable {
		return r
	}
	f := out.Fields
	r.Total, r.Currency, r.FiscalSign, r.SellerBIN, r.MerchantName = f.Total, f.Currency, f.FiscalSign, f.SellerBIN, f.MerchantName
	if !f.IssuedAt.IsZero() {
		t := f.IssuedAt
		r.IssuedAt = &t
	}
	return r
}

func (p *Processor) now() time.Time {
	if p.Now != nil {
		return p.Now()
	}
	return time.Now()
}
