package domain

import (
	"errors"
	"testing"
	"time"
)

// validBIN has a correct checksum (synthetic).
const validBIN = "900101300017"

func newReceipt(t *testing.T, tx *Transaction) *Receipt {
	t.Helper()
	r, err := NewReceipt(NewID(), tx, "image/jpeg", now)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func goodData(t *testing.T, tx *Transaction) ReceiptData {
	return ReceiptData{Total: tx.Amount(), HasTotal: true, IssuedAt: tx.CreatedAt().Add(-5 * time.Minute),
		FiscalSign: "1234567890", SellerBIN: validBIN, MerchantName: "MAGNUM"}
}

func TestNewReceiptOnlyForPurchases(t *testing.T) {
	m := kzt(t, "10")
	w, _ := New(NewParams{ID: NewID(), AccountID: NewID(), Kind: KindWithdrawal, Amount: m, Now: now})
	if _, err := NewReceipt(NewID(), w, "image/jpeg", now); !errors.Is(err, ErrReceiptNotPurchase) {
		t.Fatalf("withdrawal: %v", err)
	}
	if _, err := NewReceipt(NewID(), purchase(t), "image/gif", now); err == nil {
		t.Fatal("gif accepted")
	}
	r := newReceipt(t, purchase(t))
	if r.Status() != ReceiptAwaitingUpload || r.ObjectKey() == "" || r.IsUploaded() {
		t.Fatalf("new receipt: %+v", r)
	}
}

func TestVerifyMatchingReceipt(t *testing.T) {
	tx := purchase(t)
	r := newReceipt(t, tx)
	if err := r.Verify(r.ObjectKey(), goodData(t, tx), tx, now); err != nil {
		t.Fatal(err)
	}
	if r.Status() != ReceiptVerified || len(r.Mismatches()) != 0 || r.ProcessedAt().IsZero() {
		t.Fatalf("got %s %v", r.Status(), r.Mismatches())
	}
	if err := r.Verify(r.ObjectKey(), goodData(t, tx), tx, now); !errors.Is(err, ErrReceiptAlreadyDecided) {
		t.Fatalf("second result: %v", err)
	}
}

func TestVerifyFindsEveryMismatch(t *testing.T) {
	tx := purchase(t)
	r := newReceipt(t, tx)
	d := goodData(t, tx)
	d.Total = kzt(t, "1499")
	d.IssuedAt = tx.CreatedAt().Add(-48 * time.Hour)
	d.FiscalSign = ""
	d.SellerBIN = "900101300014"
	if err := r.Verify(r.ObjectKey(), d, tx, now); err != nil {
		t.Fatal(err)
	}
	want := []string{MismatchAmount, MismatchDate, MismatchFiscalSign, MismatchSellerBINBad}
	got := r.Mismatches()
	if r.Status() != ReceiptMismatch || len(got) != len(want) {
		t.Fatalf("got %s %v", r.Status(), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v want %v", got, want)
		}
	}
}

func TestNoTotalMeansUnreadableAndCanRetry(t *testing.T) {
	tx := purchase(t)
	r := newReceipt(t, tx)
	oldKey := r.ObjectKey()
	if err := r.Verify(oldKey, ReceiptData{FiscalSign: "123456"}, tx, now); err != nil || r.Status() != ReceiptUnreadable {
		t.Fatalf("no total: %v %s", err, r.Status())
	}
	if err := r.RestartUpload("image/png", now.Add(time.Minute)); err != nil || r.ObjectKey() == oldKey {
		t.Fatalf("restart: %v %s", err, r.ObjectKey())
	}
	// A late result for the old file is rejected.
	if err := r.Verify(oldKey, goodData(t, tx), tx, now); err == nil {
		t.Fatal("result for old upload accepted")
	}
	if err := r.Verify(r.ObjectKey(), goodData(t, tx), tx, now); err != nil || r.Status() != ReceiptVerified {
		t.Fatalf("second upload: %v %s", err, r.Status())
	}
	if err := r.RestartUpload("image/png", now); !errors.Is(err, ErrReceiptExists) {
		t.Fatalf("restart after verified: %v", err)
	}
}

func TestValidBIN(t *testing.T) {
	if !ValidBIN(validBIN) || ValidBIN("900101300014") || ValidBIN("12345") {
		t.Fatal("BIN checksum")
	}
}
