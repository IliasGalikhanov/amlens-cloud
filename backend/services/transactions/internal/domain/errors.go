package domain

import (
	"errors"
	"fmt"
)

// Errors returned by the repository.
var (
	ErrNotFound       = errors.New("transaction not found")
	ErrDuplicateKey   = errors.New("idempotency key already used for this account")
	ErrAlreadyDecided = errors.New("transaction is already approved or declined")
)

// Errors returned by the account directory.
var (
	ErrAccountNotFound      = errors.New("account not found")
	ErrDirectoryUnavailable = errors.New("accounts-service unavailable")
)

// ValidationError reports bad input for one field.
type ValidationError struct {
	Field  string
	Reason string
}

func (e *ValidationError) Error() string { return fmt.Sprintf("%s: %s", e.Field, e.Reason) }

func invalid(field, reason string) error { return &ValidationError{Field: field, Reason: reason} }

// Invalid builds a ValidationError; used by the application layer.
func Invalid(field, reason string) error { return invalid(field, reason) }
