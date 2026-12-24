// Package security holds the PIN hasher.
package security

import "golang.org/x/crypto/bcrypt"

// Bcrypt implements domain.PINHasher. A 4-digit PIN has few variants, so the
// attempt limit in domain.Customer matters more than the hash.
type Bcrypt struct{ cost int }

// NewBcrypt uses cost; bcrypt.MinCost in tests to keep them fast.
func NewBcrypt(cost int) Bcrypt { return Bcrypt{cost: cost} }

func (b Bcrypt) Hash(pin string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte(pin), b.cost)
	return string(h), err
}

func (b Bcrypt) Matches(hash, pin string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pin)) == nil
}
