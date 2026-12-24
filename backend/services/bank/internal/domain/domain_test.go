package domain

import (
	"errors"
	"testing"
	"time"
)

func TestParsePhone(t *testing.T) {
	for _, s := range []string{"+77011234567", "87011234567", "8 (701) 123-45-67", "7011234567"} {
		if p, err := ParsePhone(s); err != nil || p != "+77011234567" {
			t.Errorf("%q: %q %v", s, p, err)
		}
	}
	for _, s := range []string{"", "123", "+7701123456a", "+770112345678"} {
		if _, err := ParsePhone(s); err == nil {
			t.Errorf("%q accepted", s)
		}
	}
}

func TestParseMoney(t *testing.T) {
	for s, want := range map[string]Money{"900": 90000, "0.5": 50, "1500.05": 150005} {
		if m, err := ParseMoney(s); err != nil || m != want {
			t.Errorf("%q: %d %v", s, m, err)
		}
	}
	for _, s := range []string{"", "0", "-5", "1.234", "1e5", "1000000001", "1,5"} {
		if _, err := ParseMoney(s); err == nil {
			t.Errorf("%q accepted", s)
		}
	}
}

// The check accounts-service makes, written independently of controlDigit.
func TestDemoIINIsValidAndNobodys(t *testing.T) {
	for n := range uint32(2000) {
		s := DemoIIN(n)
		if len(s) != 12 || s[:6] != "000000" {
			t.Fatalf("%d: %q", n, s)
		}
		sum := func(w ...int) (total int) {
			for i := range w {
				total += int(s[i]-'0') * w[i]
			}
			return total % 11
		}
		c := sum(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11)
		if c == 10 {
			c = sum(3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2)
		}
		if c != int(s[11]-'0') {
			t.Fatalf("%d: %q has a wrong control digit", n, s)
		}
	}
}

func TestLoginLock(t *testing.T) {
	now := time.Now()
	c := &Customer{}
	for i := range MaxPINAttempts {
		if err := c.BeginLogin(now); err != nil {
			t.Fatalf("attempt %d: %v", i+1, err)
		}
	}
	if err := c.BeginLogin(now); !errors.Is(err, ErrLoginLocked) {
		t.Fatalf("not locked: %v", err)
	}
	if err := c.BeginLogin(now.Add(PINLockTime)); err != nil || c.FailedAttempts != 1 {
		t.Fatalf("lock did not expire: %v, %d", err, c.FailedAttempts)
	}
}

func TestApplyMovesMoneyOnce(t *testing.T) {
	now := time.Now()
	from, to := &Customer{Balance: 1000}, &Customer{Balance: 5}
	if err := from.Hold(1001); !errors.Is(err, ErrInsufficientFunds) {
		t.Fatalf("overdraft: %v", err)
	}
	if err := from.Hold(600); err != nil {
		t.Fatal(err)
	}
	p := &Payment{Kind: KindTransfer, Amount: 600, Status: StatusProcessing}
	if err := p.Apply(Verdict{Status: StatusReview, AntifraudID: "x"}, from, to, now); err != nil {
		t.Fatal(err)
	}
	if from.Available() != 400 || to.Balance != 5 {
		t.Fatalf("review moved money: %+v %+v", from, to)
	}
	if err := p.Apply(Verdict{Status: StatusCompleted}, from, to, now); err != nil {
		t.Fatal(err)
	}
	if from.Balance != 400 || from.Held != 0 || to.Balance != 605 || p.AntifraudID != "x" {
		t.Fatalf("%+v %+v %+v", from, to, p)
	}
	if err := p.Apply(Verdict{Status: StatusRejected}, from, to, now); !errors.Is(err, ErrAlreadySettled) {
		t.Fatalf("settled twice: %v", err)
	}
}

func TestPublicNameHidesSurname(t *testing.T) {
	if got := (&Customer{FullName: "Алия Серикова"}).PublicName(); got != "Алия С." {
		t.Fatal(got)
	}
}
