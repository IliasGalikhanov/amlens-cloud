package domain

import (
	"context"
	"time"
)

// Repository stores transactions.
type Repository interface {
	// Add stores t. In the same database transaction it serialises all
	// additions for t's account, sums what the account already spent in day
	// (pending, review and approved) and calls decide, which may decline t.
	// Without this lock two parallel payments could both pass the limit.
	// Returns ErrDuplicateKey when the idempotency key was already used.
	Add(ctx context.Context, t *Transaction, day DayRange, decide func(t *Transaction, spentMinor int64)) error
	// Get returns ErrNotFound when the transaction does not exist.
	Get(ctx context.Context, id ID) (*Transaction, error)
	// GetByIdempotencyKey returns ErrNotFound when the key is unused.
	GetByIdempotencyKey(ctx context.Context, accountID ID, key string) (*Transaction, error)
	// List returns transactions newest first.
	List(ctx context.Context, f ListFilter) ([]*Transaction, error)
	// Update loads, locks, changes and saves one transaction atomically.
	Update(ctx context.Context, id ID, change func(*Transaction) error) (*Transaction, error)
}

// DayRange is one bank day [From, To) in UTC.
type DayRange struct {
	From, To time.Time
}

// DayOf returns the bank day containing t in the bank's time zone.
func DayOf(t time.Time, loc *time.Location) DayRange {
	local := t.In(loc)
	from := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	return DayRange{From: from.UTC(), To: from.AddDate(0, 0, 1).UTC()}
}

// ListFilter narrows List. Zero values mean no filter.
type ListFilter struct {
	AccountID ID
	Status    Status
	Limit     int
	Offset    int
}

// AccountInfo is what transactions needs to know about an account. It is
// read from accounts-service and never stored here.
type AccountInfo struct {
	ID          ID
	Currency    Currency
	DailyLimit  Money
	CanTransact bool
}

// AccountDirectory looks up accounts in accounts-service.
type AccountDirectory interface {
	// GetAccount returns ErrAccountNotFound for an unknown account.
	GetAccount(ctx context.Context, id ID) (AccountInfo, error)
}

// Scorer asks scoring-service to assess a transaction. Calls for the same
// transaction id return the same result, so retries are safe.
type Scorer interface {
	Score(ctx context.Context, t *Transaction) (RiskAssessment, error)
}
