package domain

import (
	"errors"
	"fmt"
)

// Repository errors.
var (
	ErrRuleNotFound       = errors.New("rule not found")
	ErrRuleNameTaken      = errors.New("rule name already exists")
	ErrEvaluationNotFound = errors.New("evaluation not found")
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
