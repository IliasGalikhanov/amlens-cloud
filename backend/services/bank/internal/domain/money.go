package domain

import (
	"fmt"
	"strconv"
	"strings"
)

// Currency is the only currency of the mini-bank.
const Currency = "KZT"

// Money is an amount in tiyn. Integers avoid the rounding errors of float64.
type Money int64

// maxPayment (1 billion KZT) keeps sums far from int64 overflow.
const maxPayment Money = 1_000_000_000_00

// ParseMoney parses a positive decimal such as "1500", "1500.5" or "1500.50".
func ParseMoney(s string) (Money, error) {
	whole, frac, hasDot := strings.Cut(strings.TrimSpace(s), ".")
	if whole == "" || len(whole) > 12 || !digits(whole) ||
		(hasDot && (len(frac) == 0 || len(frac) > 2 || !digits(frac))) {
		return 0, Invalid("amount", `must be a decimal with up to 2 fraction digits, e.g. "1500.50"`)
	}
	for len(frac) < 2 {
		frac += "0"
	}
	n, err := strconv.ParseInt(whole+frac, 10, 64)
	if err != nil || Money(n) > maxPayment {
		return 0, Invalid("amount", "is too large")
	}
	if n == 0 {
		return 0, Invalid("amount", "must be greater than zero")
	}
	return Money(n), nil
}

// String formats the amount as a decimal with two fraction digits.
func (m Money) String() string { return fmt.Sprintf("%d.%02d", m/100, m%100) }

func digits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}
