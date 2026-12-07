package domain

import (
	"errors"
	"fmt"
)

// Errors returned by the repository.
var (
	ErrNotFound    = errors.New("account not found")
	ErrNumberTaken = errors.New("account number already exists")
)

// Errors for operations that the account's current state does not allow.
var (
	ErrAccountClosed    = errors.New("account is closed")
	ErrAlreadyBlocked   = errors.New("account is already blocked")
	ErrNotBlocked       = errors.New("account is not blocked")
	ErrCurrencyMismatch = errors.New("currency does not match the account currency")
)

// ValidationError reports bad input for one field.
type ValidationError struct {
	Field  string
	Reason string
}

func (e *ValidationError) Error() string { return fmt.Sprintf("%s: %s", e.Field, e.Reason) }

func invalid(field, reason string) error { return &ValidationError{Field: field, Reason: reason} }
