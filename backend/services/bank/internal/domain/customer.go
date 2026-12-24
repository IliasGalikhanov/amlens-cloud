// Package domain holds the mini-bank: customers with a balance and the
// payments between them. It knows nothing about HTTP, SQL or the anti-fraud API.
package domain

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// ID identifies a customer or a payment.
type ID string

// NewID returns a random UUID v4.
func NewID() ID { return ID(uuid.NewString()) }

// ParseID accepts a UUID.
func ParseID(s string) (ID, error) {
	u, err := uuid.Parse(strings.TrimSpace(s))
	if err != nil {
		return "", Invalid("id", "must be a UUID")
	}
	return ID(u.String()), nil
}

// Phone is a Kazakhstan number in the form +7XXXXXXXXXX.
type Phone string

// ParsePhone accepts the usual spellings: +7 701..., 8 (701) ..., 701....
func ParsePhone(s string) (Phone, error) {
	d := strings.NewReplacer(" ", "", "-", "", "(", "", ")", "").Replace(s)
	d = strings.TrimPrefix(d, "+")
	if len(d) == 11 && (d[0] == '7' || d[0] == '8') {
		d = d[1:]
	}
	if len(d) != 10 || !digits(d) {
		return "", Invalid("phone", "must be a phone number like +77011234567")
	}
	return Phone("+7" + d), nil
}

// ValidatePIN checks the sign-in PIN.
func ValidatePIN(pin string) error {
	if len(pin) < 4 || len(pin) > 6 || !digits(pin) {
		return Invalid("pin", "must be 4 to 6 digits")
	}
	return nil
}

// ParseFullName trims the name and collapses spaces.
func ParseFullName(s string) (string, error) {
	name := strings.Join(strings.Fields(s), " ")
	if n := utf8.RuneCountInString(name); n < 2 || n > 200 {
		return "", Invalid("full_name", "must be 2 to 200 characters")
	}
	return name, nil
}

// A short PIN is safe only if it cannot be guessed by trying them all.
const (
	MaxPINAttempts = 5
	PINLockTime    = 15 * time.Minute
)

// Customer is a client of the bank with a single KZT account.
//
// Balance is all the money, Held is the part reserved by payments that the
// anti-fraud system has not decided on yet: 0 <= Held <= Balance.
type Customer struct {
	ID             ID
	Phone          Phone
	FullName       string
	PINHash        string
	FailedAttempts int
	LockedUntil    time.Time // zero when not locked
	AccountID      string    // account in the anti-fraud system
	AccountNumber  string
	Balance        Money
	Held           Money
	CreatedAt      time.Time
}

// Available is what the customer can spend now.
func (c *Customer) Available() Money { return c.Balance - c.Held }

// PublicName hides the surname from other customers: "Aliya S."
func (c *Customer) PublicName() string {
	parts := strings.Fields(c.FullName)
	if len(parts) < 2 {
		return c.FullName
	}
	initial, _ := utf8.DecodeRuneInString(parts[1])
	return parts[0] + " " + string(initial) + "."
}

// BeginLogin counts the attempt before the PIN is compared, so parallel
// guesses cannot slip past the limit.
func (c *Customer) BeginLogin(now time.Time) error {
	if now.Before(c.LockedUntil) {
		return ErrLoginLocked
	}
	if c.FailedAttempts >= MaxPINAttempts { // the lock has expired
		c.FailedAttempts = 0
	}
	c.FailedAttempts++
	c.LockedUntil = time.Time{}
	if c.FailedAttempts >= MaxPINAttempts {
		c.LockedUntil = now.Add(PINLockTime)
	}
	return nil
}

// LoginSucceeded forgets earlier wrong attempts.
func (c *Customer) LoginSucceeded() {
	c.FailedAttempts = 0
	c.LockedUntil = time.Time{}
}

// Hold reserves money for a payment that is being checked.
func (c *Customer) Hold(m Money) error {
	if m > c.Available() {
		return ErrInsufficientFunds
	}
	c.Held += m
	return nil
}
