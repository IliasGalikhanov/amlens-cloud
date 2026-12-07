package domain

import (
	"context"
	"errors"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"
)

// UserRole is who the user is in the system. Service identities are not
// users: they never sign in with a password.
type UserRole string

const (
	UserRoleAdmin   UserRole = "admin"
	UserRoleAnalyst UserRole = "analyst"
)

// ParseUserRole validates a role from input.
func ParseUserRole(s string) (UserRole, error) {
	switch r := UserRole(s); r {
	case UserRoleAdmin, UserRoleAnalyst:
		return r, nil
	}
	return "", invalid("role", "must be admin or analyst")
}

// User errors.
var (
	ErrUserNotFound       = errors.New("user not found")
	ErrEmailTaken         = errors.New("email is already registered")
	ErrInvalidCredentials = errors.New("invalid email or password")
)

// User is a person who signs in: an analyst or an administrator.
type User struct {
	id           ID
	email        string
	passwordHash string
	role         UserRole
	createdAt    time.Time
}

// ParseEmail normalises an address to lower case.
func ParseEmail(s string) (string, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	addr, err := mail.ParseAddress(s)
	if err != nil || addr.Address != s || len(s) > 254 {
		return "", invalid("email", "must be a valid email address")
	}
	return s, nil
}

// Password length bounds. 72 bytes is the bcrypt input limit.
const (
	MinPasswordRunes = 10
	MaxPasswordBytes = 72
)

// ValidatePassword enforces the password policy before hashing.
func ValidatePassword(p string) error {
	if utf8.RuneCountInString(p) < MinPasswordRunes {
		return invalid("password", "must be at least 10 characters")
	}
	if len(p) > MaxPasswordBytes {
		return invalid("password", "must be at most 72 bytes")
	}
	return nil
}

// NewUser creates a user from an already hashed password.
func NewUser(id ID, email, passwordHash string, role UserRole, now time.Time) *User {
	return &User{id: id, email: email, passwordHash: passwordHash, role: role, createdAt: normaliseTime(now)}
}

func (u *User) ID() ID               { return u.id }
func (u *User) Email() string        { return u.email }
func (u *User) PasswordHash() string { return u.passwordHash }
func (u *User) Role() UserRole       { return u.role }
func (u *User) CreatedAt() time.Time { return u.createdAt }

// RestoreUser rebuilds a user loaded from storage.
func RestoreUser(id ID, email, passwordHash string, role UserRole, createdAt time.Time) *User {
	return &User{id: id, email: email, passwordHash: passwordHash, role: role, createdAt: createdAt.UTC()}
}

// UserRepository stores users.
type UserRepository interface {
	// Create returns ErrEmailTaken when the email exists.
	Create(ctx context.Context, u *User) error
	// GetByEmail returns ErrUserNotFound when there is no such user.
	GetByEmail(ctx context.Context, email string) (*User, error)
	// GetByID returns ErrUserNotFound when there is no such user.
	GetByID(ctx context.Context, id ID) (*User, error)
}

// PasswordHasher hashes and checks passwords; bcrypt lives in infra.
type PasswordHasher interface {
	Hash(password string) (string, error)
	// Matches reports whether password produces hash.
	Matches(hash, password string) bool
}
