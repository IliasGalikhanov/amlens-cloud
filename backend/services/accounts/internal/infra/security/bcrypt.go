// Package security holds the password hasher and the token adapter.
package security

import (
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Bcrypt implements domain.PasswordHasher. bcrypt is slow on purpose and
// salts every hash, so a leaked table cannot be reversed with lookup tables.
type Bcrypt struct{ cost int }

// NewBcrypt uses cost; bcrypt.DefaultCost (10) or more in production,
// bcrypt.MinCost in tests to keep them fast.
func NewBcrypt(cost int) Bcrypt { return Bcrypt{cost: cost} }

func (b Bcrypt) Hash(password string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte(password), b.cost)
	return string(h), err
}

func (b Bcrypt) Matches(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

// TokenIssuer adapts platform/auth tokens to the app.TokenIssuer interface.
type TokenIssuer struct{ Tokens *auth.Tokens }

func (t TokenIssuer) IssueForUser(userID string, role domain.UserRole) (string, time.Time, error) {
	return t.Tokens.Issue(userID, auth.Role(role))
}
