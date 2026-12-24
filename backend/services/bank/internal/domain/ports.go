package domain

import (
	"context"
	"time"
)

// Repository stores customers and payments. Every method that moves money
// is one database transaction.
type Repository interface {
	// CreateCustomer returns ErrPhoneTaken when the phone exists.
	CreateCustomer(ctx context.Context, c *Customer) error
	// GetCustomer and GetCustomerByPhone return ErrCustomerNotFound.
	GetCustomer(ctx context.Context, id ID) (*Customer, error)
	GetCustomerByPhone(ctx context.Context, phone Phone) (*Customer, error)
	// UpdateLogin loads, locks, changes and saves the sign-in counters.
	UpdateLogin(ctx context.Context, id ID, change func(*Customer) error) error

	// StartPayment holds the money and stores the payment. If the customer
	// already used the idempotency key, it returns the earlier payment and
	// changes nothing; for another operation, ErrIdempotencyConflict.
	StartPayment(ctx context.Context, p *Payment) (stored *Payment, replayed bool, err error)
	// ApplyVerdict calls Payment.Apply with both customers locked. For a
	// payment that is already final it returns it unchanged.
	ApplyVerdict(ctx context.Context, id ID, v Verdict, now time.Time) (*Payment, error)
	// GetPayment returns ErrPaymentNotFound.
	GetPayment(ctx context.Context, id ID) (*Payment, error)
	// ListPayments returns the customer's outgoing payments and completed
	// incoming ones, newest first.
	ListPayments(ctx context.Context, customer ID, limit, offset int) ([]*Payment, error)
	// TakeUnsettled returns payments in review, and processing ones created
	// before stuckBefore, least recently checked first, and marks them checked.
	TakeUnsettled(ctx context.Context, stuckBefore, now time.Time, limit int) ([]*Payment, error)
}

// Antifraud is the AMLens system in the cloud. Errors are
// ErrAntifraudUnavailable or ErrAntifraudRefused.
type Antifraud interface {
	OpenAccount(ctx context.Context, holderName, iin string) (id, number string, err error)
	// Submit is idempotent by payment id: repeating it returns the same verdict.
	Submit(ctx context.Context, p *Payment) (Verdict, error)
	// Check asks for the current verdict of a submitted payment.
	Check(ctx context.Context, antifraudID string) (Verdict, error)
}

// PINHasher hashes and checks PINs.
type PINHasher interface {
	Hash(pin string) (string, error)
	Matches(hash, pin string) bool
}
