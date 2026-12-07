package domain

// Money is deliberately copied from accounts-service, as in
// transactions-service: services share no domain code, so each can change
// its model without breaking the others.

import (
	"fmt"
	"strconv"
	"strings"
)

// Currency is an ISO 4217 code supported by the system.
type Currency string

const (
	KZT Currency = "KZT"
	USD Currency = "USD"
	EUR Currency = "EUR"
	RUB Currency = "RUB"
)

// ParseCurrency accepts a supported code in any letter case.
func ParseCurrency(s string) (Currency, error) {
	c := Currency(strings.ToUpper(strings.TrimSpace(s)))
	switch c {
	case KZT, USD, EUR, RUB:
		return c, nil
	}
	return "", invalid("currency", "must be one of KZT, USD, EUR, RUB")
}

// maxMinor keeps amounts far from int64 overflow: 10^15 major units.
const maxMinor = 1_000_000_000_000_000_00

// Money is an amount in minor units (tiyn, cents) with its currency.
// Integers avoid the rounding errors of float64.
type Money struct {
	minor    int64
	currency Currency
}

// NewMoney builds Money from minor units.
func NewMoney(minor int64, c Currency) (Money, error) {
	if minor < 0 || minor > maxMinor {
		return Money{}, invalid("amount", "out of range")
	}
	return Money{minor: minor, currency: c}, nil
}

// ParseMoney parses a decimal string such as "1500", "1500.5" or "1500.50".
func ParseMoney(amount string, c Currency) (Money, error) {
	s := strings.TrimSpace(amount)
	whole, frac, hasDot := strings.Cut(s, ".")
	if whole == "" || len(whole) > 15 || !digits(whole) ||
		(hasDot && (len(frac) == 0 || len(frac) > 2 || !digits(frac))) {
		return Money{}, invalid("amount", `must be a positive decimal with up to 2 fraction digits, e.g. "1500.50"`)
	}
	for len(frac) < 2 {
		frac += "0"
	}
	minor, err := strconv.ParseInt(whole+frac, 10, 64)
	if err != nil {
		return Money{}, invalid("amount", "out of range")
	}
	return NewMoney(minor, c)
}

func digits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// Minor returns the amount in minor units.
func (m Money) Minor() int64 { return m.minor }

// Currency returns the currency.
func (m Money) Currency() Currency { return m.currency }

// IsPositive reports whether the amount is greater than zero.
func (m Money) IsPositive() bool { return m.minor > 0 }

// Amount formats the amount as a decimal string with two fraction digits.
func (m Money) Amount() string { return fmt.Sprintf("%d.%02d", m.minor/100, m.minor%100) }

func (m Money) String() string { return m.Amount() + " " + string(m.currency) }
