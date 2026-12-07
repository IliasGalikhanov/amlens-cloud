package domain

import (
	"errors"
	"testing"
	"time"
)

var now = time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

func kzt(t *testing.T, amount string) Money {
	t.Helper()
	m, err := ParseMoney(amount, KZT)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func purchase(t *testing.T) *Transaction {
	t.Helper()
	tx, err := New(NewParams{ID: NewID(), AccountID: NewID(), Kind: KindPurchase,
		Amount: kzt(t, "1500"), MerchantName: " Magnum   Cash&Carry ", Now: now})
	if err != nil {
		t.Fatal(err)
	}
	return tx
}

func TestNewChecksFieldsAgainstKind(t *testing.T) {
	acc, other := NewID(), NewID()
	cases := map[string]NewParams{
		"merchant_name":           {Kind: KindPurchase, Amount: kzt(t, "1")},
		"counterparty_account_id": {Kind: KindTransfer, AccountID: acc, Amount: kzt(t, "1")},
		"amount":                  {Kind: KindWithdrawal, Amount: kzt(t, "0")},
		"kind":                    {Kind: KindWithdrawal, Amount: kzt(t, "1"), CounterpartyID: other},
	}
	for field, p := range cases {
		var ve *ValidationError
		if _, err := New(p); !errors.As(err, &ve) || ve.Field != field {
			t.Errorf("%s: got %v", field, err)
		}
	}
	self := NewParams{Kind: KindTransfer, AccountID: acc, CounterpartyID: acc, Amount: kzt(t, "1")}
	if _, err := New(self); err == nil {
		t.Error("transfer to self accepted")
	}
}

func TestNewPurchase(t *testing.T) {
	tx := purchase(t)
	if tx.Status() != StatusPending || tx.MerchantName() != "Magnum Cash&Carry" {
		t.Fatalf("unexpected: %+v", tx)
	}
}

func TestDecisionsAreFinal(t *testing.T) {
	tx := purchase(t)
	if err := tx.Decline("x", "u1", now); err == nil {
		t.Fatal("short reason accepted")
	}
	if err := tx.Approve("u1", now); err != nil || tx.Status() != StatusApproved || tx.DecidedBy() != "u1" {
		t.Fatalf("approve: %v", err)
	}
	if err := tx.Decline("too late", "u2", now); !errors.Is(err, ErrAlreadyDecided) {
		t.Fatalf("decline after approve: %v", err)
	}
}

func TestSameRequest(t *testing.T) {
	tx := purchase(t)
	p := NewParams{AccountID: tx.AccountID(), Kind: KindPurchase, Amount: kzt(t, "1500"), MerchantName: "Magnum Cash&Carry"}
	if !tx.SameRequest(p) {
		t.Fatal("identical request not recognised")
	}
	p.Amount = kzt(t, "1501")
	if tx.SameRequest(p) {
		t.Fatal("different amount treated as same")
	}
}

func TestDayOfUsesBankTimeZone(t *testing.T) {
	almaty := time.FixedZone("ALA", 5*3600)
	// 20:30 UTC on 7 Dec is 01:30 on 8 Dec in Almaty.
	d := DayOf(time.Date(2026, 12, 7, 20, 30, 0, 0, time.UTC), almaty)
	if !d.From.Equal(time.Date(2026, 12, 7, 19, 0, 0, 0, time.UTC)) || d.To.Sub(d.From) != 24*time.Hour {
		t.Fatalf("day = %+v", d)
	}
}
