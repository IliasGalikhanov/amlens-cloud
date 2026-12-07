package app

import (
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// TokenIssuer signs access tokens; platform/auth implements it.
type TokenIssuer interface {
	IssueForUser(userID string, role domain.UserRole) (token string, expiresAt time.Time, err error)
}

// AuthService runs the sign-in and user management use cases.
type AuthService struct {
	users  domain.UserRepository
	hasher domain.PasswordHasher
	tokens TokenIssuer
	now    func() time.Time
	newID  func() domain.ID
	// dummyHash is checked when the email is unknown, so a wrong email
	// takes as long as a wrong password and does not reveal which users exist.
	dummyHash string
}

// NewAuthService creates the service.
func NewAuthService(users domain.UserRepository, hasher domain.PasswordHasher, tokens TokenIssuer) (*AuthService, error) {
	dummy, err := hasher.Hash("dummy-password-for-timing")
	if err != nil {
		return nil, err
	}
	return &AuthService{
		users: users, hasher: hasher, tokens: tokens,
		now: time.Now, newID: domain.NewID, dummyHash: dummy,
	}, nil
}
