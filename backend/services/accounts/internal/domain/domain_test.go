package domain

import (
	"errors"
	"testing"
	"time"
)

// validIIN has a correct checksum (synthetic, not a real person).
const validIIN = "900101300017"

var now = time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

func mustMoney(t *testing.T, amount string) Money {
	t.Helper()
	m, err := ParseMoney(amount, KZT)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func openAccount(t *testing.T) *Account {
	t.Helper()
	a, err := Open(OpenParams{
		ID: NewID(), Number: "AF000000000000000001", HolderName: "  Aigerim   Sadykova ",
		HolderIIN: validIIN, DailyLimit: mustMoney(t, "500000"), Now: now,
	})
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func TestParseMoney(t *testing.T) {
	cases := map[string]int64{"0": 0, "1500": 150000, "1500.5": 150050, "1500.05": 150005}
	for in, want := range cases {
		m, err := ParseMoney(in, KZT)
		if err != nil || m.Minor() != want {
			t.Errorf("ParseMoney(%q) = %d, %v; want %d", in, m.Minor(), err, want)
		}
	}
	for _, in := range []string{"", "-1", "1.234", "1.", ".5", "1e3", "12a", "1234567890123456"} {
		if _, err := ParseMoney(in, KZT); err == nil {
			t.Errorf("ParseMoney(%q) accepted bad input", in)
		}
	}
	if got := mustMoney(t, "7.5").Amount(); got != "7.50" {
		t.Errorf("Amount = %q", got)
	}
}

func TestParseCurrency(t *testing.T) {
	if c, err := ParseCurrency(" kzt "); err != nil || c != KZT {
		t.Fatalf("got %q, %v", c, err)
	}
	if _, err := ParseCurrency("BTC"); err == nil {
		t.Fatal("BTC accepted")
	}
}

func TestParseIIN(t *testing.T) {
	if _, err := ParseIIN(validIIN); err != nil {
		t.Fatalf("valid IIN rejected: %v", err)
	}
	for _, in := range []string{"900101300014", "90010130001", "90010130001a"} {
		if _, err := ParseIIN(in); err == nil {
			t.Errorf("ParseIIN(%q) accepted bad input", in)
		}
	}
}

func TestOpenNormalisesAndValidates(t *testing.T) {
	a := openAccount(t)
	if a.HolderName() != "Aigerim Sadykova" || a.Status() != StatusActive || a.Currency() != KZT {
		t.Fatalf("unexpected account: %+v", a)
	}

	_, err := Open(OpenParams{HolderName: "A", DailyLimit: mustMoney(t, "1"), Now: now})
	var ve *ValidationError
	if !errors.As(err, &ve) || ve.Field != "holder_name" {
		t.Fatalf("short name: got %v", err)
	}
	_, err = Open(OpenParams{HolderName: "Aigerim", DailyLimit: mustMoney(t, "0"), Now: now})
	if !errors.As(err, &ve) || ve.Field != "daily_limit" {
		t.Fatalf("zero limit: got %v", err)
	}
}

func TestStatusTransitions(t *testing.T) {
	a := openAccount(t)
	later := now.Add(time.Hour)

	if err := a.Unblock(later); !errors.Is(err, ErrNotBlocked) {
		t.Fatalf("unblock active: %v", err)
	}
	if err := a.Block("x", later); err == nil {
		t.Fatal("short reason accepted")
	}
	if err := a.Block("suspicious velocity", later); err != nil {
		t.Fatal(err)
	}
	if a.CanTransact() || a.BlockReason() != "suspicious velocity" || !a.UpdatedAt().Equal(later) {
		t.Fatalf("block did not apply: %+v", a)
	}
	if err := a.Block("again please", later); !errors.Is(err, ErrAlreadyBlocked) {
		t.Fatalf("double block: %v", err)
	}
	if err := a.Unblock(later); err != nil || !a.CanTransact() || a.BlockReason() != "" {
		t.Fatalf("unblock: %v", err)
	}
	if err := a.Close(later); err != nil {
		t.Fatal(err)
	}
	for name, err := range map[string]error{
		"block":  a.Block("after close", later),
		"close":  a.Close(later),
		"limit":  a.ChangeDailyLimit(mustMoney(t, "10"), later),
		"unblck": a.Unblock(later),
	} {
		if !errors.Is(err, ErrAccountClosed) {
			t.Errorf("%s on closed account: %v", name, err)
		}
	}
}

func TestTimesKeepDatabasePrecision(t *testing.T) {
	a, err := Open(OpenParams{HolderName: "Aigerim", DailyLimit: mustMoney(t, "1"),
		Now: time.Date(2026, 1, 1, 0, 0, 0, 123456789, time.FixedZone("ALA", 5*3600))})
	if err != nil {
		t.Fatal(err)
	}
	if got := a.CreatedAt(); got.Nanosecond() != 123456000 || got.Location() != time.UTC {
		t.Fatalf("created_at = %s", got)
	}
}

func TestChangeDailyLimit(t *testing.T) {
	a := openAccount(t)
	usd, _ := ParseMoney("100", USD)
	if err := a.ChangeDailyLimit(usd, now); !errors.Is(err, ErrCurrencyMismatch) {
		t.Fatalf("currency mismatch: %v", err)
	}
	if err := a.ChangeDailyLimit(mustMoney(t, "0"), now); err == nil {
		t.Fatal("zero limit accepted")
	}
	if err := a.ChangeDailyLimit(mustMoney(t, "250000.75"), now); err != nil || a.DailyLimit().Amount() != "250000.75" {
		t.Fatalf("change: %v, %s", err, a.DailyLimit())
	}
}

func TestParseNumberAndID(t *testing.T) {
	if _, err := ParseNumber("AF000000000000000001"); err != nil {
		t.Fatal(err)
	}
	for _, in := range []string{"AF00", "XX000000000000000001", "AF00000000000000000a"} {
		if _, err := ParseNumber(in); err == nil {
			t.Errorf("ParseNumber(%q) accepted", in)
		}
	}
	if _, err := ParseID("not-a-uuid"); err == nil {
		t.Fatal("bad id accepted")
	}
}
