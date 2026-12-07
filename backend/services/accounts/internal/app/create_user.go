package app

import (
	"context"
	"errors"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// CreateUserInput is the raw request to register a user.
type CreateUserInput struct {
	Email    string
	Password string
	Role     string
}

// CreateUser registers an analyst or administrator.
func (s *AuthService) CreateUser(ctx context.Context, in CreateUserInput) (*domain.User, error) {
	email, err := domain.ParseEmail(in.Email)
	if err != nil {
		return nil, err
	}
	role, err := domain.ParseUserRole(in.Role)
	if err != nil {
		return nil, err
	}
	if err := domain.ValidatePassword(in.Password); err != nil {
		return nil, err
	}
	hash, err := s.hasher.Hash(in.Password)
	if err != nil {
		return nil, err
	}
	u := domain.NewUser(s.newID(), email, hash, role, s.now())
	if err := s.users.Create(ctx, u); err != nil {
		return nil, err
	}
	return u, nil
}

// EnsureAdmin creates the first administrator from configuration if that
// email is not registered yet. Safe to run on every start of every replica.
// It reports whether a user was created.
func (s *AuthService) EnsureAdmin(ctx context.Context, email, password string) (bool, error) {
	_, err := s.CreateUser(ctx, CreateUserInput{Email: email, Password: password, Role: string(domain.UserRoleAdmin)})
	if errors.Is(err, domain.ErrEmailTaken) {
		return false, nil
	}
	return err == nil, err
}
