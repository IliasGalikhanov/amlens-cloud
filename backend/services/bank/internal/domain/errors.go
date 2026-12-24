package domain

import (
	"errors"
	"fmt"
)

// Errors of the bank.
var (
	ErrCustomerNotFound    = errors.New("customer not found")
	ErrPhoneTaken          = errors.New("phone is already registered")
	ErrInvalidCredentials  = errors.New("invalid phone or PIN")
	ErrLoginLocked         = errors.New("too many wrong PINs, try again later")
	ErrRecipientNotFound   = errors.New("no customer with this phone")
	ErrInsufficientFunds   = errors.New("not enough money on the account")
	ErrPaymentNotFound     = errors.New("payment not found")
	ErrAlreadySettled      = errors.New("payment is already settled")
	ErrIdempotencyConflict = errors.New("idempotency key was used for a different payment")
	// ErrAntifraudUnavailable: no usable answer, the outcome is unknown.
	ErrAntifraudUnavailable = errors.New("anti-fraud system is unavailable")
	// ErrAntifraudRefused: the request itself was rejected, nothing was stored there.
	ErrAntifraudRefused = errors.New("anti-fraud system refused the request")
)

// ValidationError reports bad input for one field.
type ValidationError struct {
	Field  string
	Reason string
}

func (e *ValidationError) Error() string { return fmt.Sprintf("%s: %s", e.Field, e.Reason) }

// Invalid builds a ValidationError.
func Invalid(field, reason string) error { return &ValidationError{Field: field, Reason: reason} }
