package app_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/memory"
)

type receiptFixture struct {
	*fixture
	receipts *app.ReceiptService
}

func newReceiptFixture(t *testing.T) *receiptFixture {
	t.Helper()
	f := newFixture(t)
	txRepo := memory.New()
	f.svc = app.NewService(txRepo, f.accounts, f.scorer, almaty, app.WithClock(func() time.Time { return f.clock }))
	rs := app.NewReceiptService(txRepo, memory.NewReceipts(), memory.Storage{}, app.ReceiptConfig{UploadTTL: 15 * time.Minute, DownloadTTL: 5 * time.Minute})
	return &receiptFixture{fixture: f, receipts: rs}
}

func TestReceiptUploadAndVerify(t *testing.T) {
	ctx := context.Background()
	f := newReceiptFixture(t)
	tx := f.create(t, buy(f.account(t, "100000", true), "1500"))

	ticket, err := f.receipts.RequestUpload(ctx, string(tx.ID()), "image/jpeg")
	if err != nil {
		t.Fatal(err)
	}
	key := ticket.Receipt.ObjectKey()
	if !strings.Contains(ticket.UploadURL, key) || !strings.HasPrefix(key, "receipts/"+string(tx.ID())+"/") {
		t.Fatalf("ticket: %+v", ticket)
	}

	// Before processing there is no download link.
	view, err := f.receipts.GetReceipt(ctx, string(tx.ID()))
	if err != nil || view.DownloadURL != "" {
		t.Fatalf("before upload: %v %+v", err, view)
	}

	r, err := f.receipts.RecordResult(ctx, string(ticket.Receipt.ID()), app.ResultInput{
		ObjectKey: key, Readable: true, Total: "1500.00", Currency: "KZT",
		IssuedAt: tx.CreatedAt(), FiscalSign: "0123456789", SellerBIN: "900101300017", MerchantName: "MAGNUM",
	})
	if err != nil || r.Status() != domain.ReceiptVerified {
		t.Fatalf("verify: %v %v", err, r)
	}
	view, _ = f.receipts.GetReceipt(ctx, string(tx.ID()))
	if view.DownloadURL == "" || view.Receipt.Extracted().MerchantName != "MAGNUM" {
		t.Fatalf("after: %+v", view)
	}

	// Duplicate delivery of the same result is reported, not applied twice.
	if _, err := f.receipts.RecordResult(ctx, string(r.ID()), app.ResultInput{ObjectKey: key, Readable: false}); !errors.Is(err, domain.ErrReceiptAlreadyDecided) {
		t.Fatalf("duplicate: %v", err)
	}
	if _, err := f.receipts.RequestUpload(ctx, string(tx.ID()), "image/jpeg"); !errors.Is(err, domain.ErrReceiptExists) {
		t.Fatalf("upload after verified: %v", err)
	}
}

func TestReceiptMismatchAndUnreadable(t *testing.T) {
	ctx := context.Background()
	f := newReceiptFixture(t)
	acc := f.account(t, "100000", true)

	tx := f.create(t, buy(acc, "1500"))
	ticket, _ := f.receipts.RequestUpload(ctx, string(tx.ID()), "image/png")
	r, err := f.receipts.RecordResult(ctx, string(ticket.Receipt.ID()), app.ResultInput{
		ObjectKey: ticket.Receipt.ObjectKey(), Readable: true, Total: "15000", Currency: "KZT", FiscalSign: "0123456789",
	})
	if err != nil || r.Status() != domain.ReceiptMismatch || r.Mismatches()[0] != domain.MismatchAmount {
		t.Fatalf("mismatch: %v %v", err, r.Mismatches())
	}

	tx2 := f.create(t, buy(acc, "10"))
	t1, _ := f.receipts.RequestUpload(ctx, string(tx2.ID()), "image/jpeg")
	if r, err := f.receipts.RecordResult(ctx, string(t1.Receipt.ID()), app.ResultInput{ObjectKey: t1.Receipt.ObjectKey()}); err != nil || r.Status() != domain.ReceiptUnreadable {
		t.Fatalf("unreadable: %v", err)
	}
	t2, err := f.receipts.RequestUpload(ctx, string(tx2.ID()), "image/jpeg")
	if err != nil || t2.Receipt.ID() != t1.Receipt.ID() || t2.Receipt.ObjectKey() == t1.Receipt.ObjectKey() {
		t.Fatalf("re-upload: %v", err)
	}
}

func TestReceiptRequestErrors(t *testing.T) {
	ctx := context.Background()
	f := newReceiptFixture(t)
	withdrawal := f.create(t, app.CreateInput{AccountID: f.account(t, "100", true), Kind: "withdrawal", Amount: "1", Currency: "KZT"})

	if _, err := f.receipts.RequestUpload(ctx, string(withdrawal.ID()), "image/jpeg"); !errors.Is(err, domain.ErrReceiptNotPurchase) {
		t.Fatalf("withdrawal: %v", err)
	}
	if _, err := f.receipts.RequestUpload(ctx, string(domain.NewID()), "image/jpeg"); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("unknown tx: %v", err)
	}
	if _, err := f.receipts.GetReceipt(ctx, string(withdrawal.ID())); !errors.Is(err, domain.ErrReceiptNotFound) {
		t.Fatalf("no receipt: %v", err)
	}
}
