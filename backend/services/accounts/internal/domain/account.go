// Package domain holds the Account aggregate and its rules. It does not know
// about HTTP, SQL or any other technical detail.
package domain

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// ID identifies an account.
type ID string

// NewID returns a random UUID v4.
func NewID() ID { return ID(uuid.NewString()) }

// ParseID accepts a UUID in canonical form.
func ParseID(s string) (ID, error) {
	u, err := uuid.Parse(s)
	if err != nil {
		return "", invalid("id", "must be a UUID")
	}
	return ID(u.String()), nil
}

// Number is the human-readable account number: "AF" and 18 digits.
type Number string

// ParseNumber validates the account number format.
func ParseNumber(s string) (Number, error) {
	if len(s) != 20 || s[:2] != "AF" || !digits(s[2:]) {
		return "", invalid("number", `must be "AF" followed by 18 digits`)
	}
	return Number(s), nil
}

// Account is the aggregate root. Fields are unexported so every change goes
// through a method that keeps the rules.
type Account struct {
	id          ID
	number      Number
	holderName  string
	holderIIN   IIN
	status      Status
	blockReason string
	dailyLimit  Money
	createdAt   time.Time
	updatedAt   time.Time
}

// OpenParams are the inputs for opening an account. ID, Number and Now are
// supplied by the application layer so the domain stays deterministic.
type OpenParams struct {
	ID         ID
	Number     Number
	HolderName string
	HolderIIN  IIN
	DailyLimit Money
	Now        time.Time
}

// Open creates a new active account.
func Open(p OpenParams) (*Account, error) {
	name, err := parseHolderName(p.HolderName)
	if err != nil {
		return nil, err
	}
	if !p.DailyLimit.IsPositive() {
		return nil, invalid("daily_limit", "must be greater than zero")
	}
	now := normaliseTime(p.Now)
	return &Account{
		id:         p.ID,
		number:     p.Number,
		holderName: name,
		holderIIN:  p.HolderIIN,
		status:     StatusActive,
		dailyLimit: p.DailyLimit,
		createdAt:  now,
		updatedAt:  now,
	}, nil
}

func parseHolderName(s string) (string, error) {
	name := strings.Join(strings.Fields(s), " ")
	if n := utf8.RuneCountInString(name); n < 2 || n > 200 {
		return "", invalid("holder_name", "must be 2 to 200 characters")
	}
	return name, nil
}

// Block stops the account from making transactions, for example after a
// fraud alert. A reason is required for the audit trail.
func (a *Account) Block(reason string, now time.Time) error {
	if a.status == StatusClosed {
		return ErrAccountClosed
	}
	if a.status == StatusBlocked {
		return ErrAlreadyBlocked
	}
	reason = strings.TrimSpace(reason)
	if n := utf8.RuneCountInString(reason); n < 3 || n > 500 {
		return invalid("reason", "must be 3 to 500 characters")
	}
	a.status = StatusBlocked
	a.blockReason = reason
	a.touch(now)
	return nil
}

// Unblock returns a blocked account to active.
func (a *Account) Unblock(now time.Time) error {
	if a.status == StatusClosed {
		return ErrAccountClosed
	}
	if a.status != StatusBlocked {
		return ErrNotBlocked
	}
	a.status = StatusActive
	a.blockReason = ""
	a.touch(now)
	return nil
}

// Close closes the account for good.
func (a *Account) Close(now time.Time) error {
	if a.status == StatusClosed {
		return ErrAccountClosed
	}
	a.status = StatusClosed
	a.touch(now)
	return nil
}

// ChangeDailyLimit sets a new daily spending limit in the account currency.
func (a *Account) ChangeDailyLimit(limit Money, now time.Time) error {
	if a.status == StatusClosed {
		return ErrAccountClosed
	}
	if limit.Currency() != a.dailyLimit.Currency() {
		return ErrCurrencyMismatch
	}
	if !limit.IsPositive() {
		return invalid("amount", "must be greater than zero")
	}
	a.dailyLimit = limit
	a.touch(now)
	return nil
}

// CanTransact reports whether the account may send or receive money.
func (a *Account) CanTransact() bool { return a.status == StatusActive }

func (a *Account) touch(now time.Time) { a.updatedAt = normaliseTime(now) }

// normaliseTime keeps UTC microseconds: the precision PostgreSQL stores, so
// an account reads back exactly as it was returned when written.
func normaliseTime(t time.Time) time.Time { return t.UTC().Truncate(time.Microsecond) }

// Getters.

func (a *Account) ID() ID               { return a.id }
func (a *Account) Number() Number       { return a.number }
func (a *Account) HolderName() string   { return a.holderName }
func (a *Account) HolderIIN() IIN       { return a.holderIIN }
func (a *Account) Currency() Currency   { return a.dailyLimit.Currency() }
func (a *Account) Status() Status       { return a.status }
func (a *Account) BlockReason() string  { return a.blockReason }
func (a *Account) DailyLimit() Money    { return a.dailyLimit }
func (a *Account) CreatedAt() time.Time { return a.createdAt }
func (a *Account) UpdatedAt() time.Time { return a.updatedAt }

// RestoreParams carries stored values back into an Account.
type RestoreParams struct {
	ID          ID
	Number      Number
	HolderName  string
	HolderIIN   IIN
	Status      Status
	BlockReason string
	DailyLimit  Money
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

// Restore rebuilds an account loaded from storage. It does not validate:
// stored data was validated when it was written.
func Restore(p RestoreParams) *Account {
	return &Account{
		id:          p.ID,
		number:      p.Number,
		holderName:  p.HolderName,
		holderIIN:   p.HolderIIN,
		status:      p.Status,
		blockReason: p.BlockReason,
		dailyLimit:  p.DailyLimit,
		createdAt:   p.CreatedAt.UTC(),
		updatedAt:   p.UpdatedAt.UTC(),
	}
}
