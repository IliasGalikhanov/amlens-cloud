package app

import (
	"context"
	"errors"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// LoginResult is an issued access token.
type LoginResult struct {
	Token     string
	ExpiresAt time.Time
	User      *domain.User
}

// Login checks email and password and issues a token. Every failure
// returns the same ErrInvalidCredentials.
func (s *AuthService) Login(ctx context.Context, email, password string) (LoginResult, error) {
	normalised, err := domain.ParseEmail(email)
	if err != nil {
		s.hasher.Matches(s.dummyHash, password)
		return LoginResult{}, domain.ErrInvalidCredentials
	}
	u, err := s.users.GetByEmail(ctx, normalised)
	if errors.Is(err, domain.ErrUserNotFound) {
		s.hasher.Matches(s.dummyHash, password)
		return LoginResult{}, domain.ErrInvalidCredentials
	}
	if err != nil {
		return LoginResult{}, err
	}
	if !s.hasher.Matches(u.PasswordHash(), password) {
		return LoginResult{}, domain.ErrInvalidCredentials
	}
	token, exp, err := s.tokens.IssueForUser(string(u.ID()), u.Role())
	if err != nil {
		return LoginResult{}, err
	}
	return LoginResult{Token: token, ExpiresAt: exp, User: u}, nil
}

// CurrentUser returns the signed-in user by id from the token.
func (s *AuthService) CurrentUser(ctx context.Context, userID string) (*domain.User, error) {
	id, err := domain.ParseID(userID)
	if err != nil {
		return nil, domain.ErrUserNotFound
	}
	return s.users.GetByID(ctx, id)
}
