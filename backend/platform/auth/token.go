// Package auth issues and verifies the JWT access tokens shared by all
// services.
//
// accounts-service signs tokens at sign-in; every service verifies them with
// the same secret (HS256, JWT_SECRET from a Kubernetes Secret), so no service
// has to call another one just to check who is asking.
package auth

import (
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Role decides what a caller may do.
type Role string

const (
	// RoleAdmin manages accounts and users.
	RoleAdmin Role = "admin"
	// RoleAnalyst reviews accounts and transactions and blocks suspicious ones.
	RoleAnalyst Role = "analyst"
	// RoleService is another backend service or the Cloud Function.
	RoleService Role = "service"
	// RoleCustomer is a client of the mini-bank. Only bank-service issues and
	// accepts it, with its own secret; no anti-fraud route allows it.
	RoleCustomer Role = "customer"
)

// ParseRole validates a role name.
func ParseRole(s string) (Role, error) {
	switch r := Role(s); r {
	case RoleAdmin, RoleAnalyst, RoleService, RoleCustomer:
		return r, nil
	}
	return "", fmt.Errorf("unknown role %q", s)
}

// Principal is the verified caller.
type Principal struct {
	Subject string // user id or service name
	Role    Role
}

// MinSecretBytes is the shortest secret accepted for HS256.
const MinSecretBytes = 32

// ErrInvalidToken hides the reason a token was rejected from the client.
var ErrInvalidToken = errors.New("invalid or expired token")

type claims struct {
	Role Role `json:"role"`
	jwt.RegisteredClaims
}

// Tokens signs and verifies access tokens.
type Tokens struct {
	secret []byte
	issuer string
	ttl    time.Duration
	now    func() time.Time
}

// NewTokens checks the settings and returns a signer/verifier.
func NewTokens(secret, issuer string, ttl time.Duration) (*Tokens, error) {
	if len(secret) < MinSecretBytes {
		return nil, fmt.Errorf("JWT secret must be at least %d bytes", MinSecretBytes)
	}
	if issuer == "" || ttl <= 0 {
		return nil, errors.New("JWT issuer and a positive TTL are required")
	}
	return &Tokens{secret: []byte(secret), issuer: issuer, ttl: ttl, now: time.Now}, nil
}

// TTL returns how long issued tokens stay valid.
func (t *Tokens) TTL() time.Duration { return t.ttl }

// Issue signs a token for subject with role.
func (t *Tokens) Issue(subject string, role Role) (token string, expiresAt time.Time, err error) {
	now := t.now()
	expiresAt = now.Add(t.ttl)
	c := claims{
		Role: role,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    t.issuer,
			Subject:   subject,
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(expiresAt),
		},
	}
	token, err = jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(t.secret)
	return token, expiresAt, err
}

// Verify checks signature, algorithm, issuer and lifetime.
func (t *Tokens) Verify(token string) (Principal, error) {
	var c claims
	_, err := jwt.ParseWithClaims(token, &c,
		func(*jwt.Token) (any, error) { return t.secret, nil },
		// Pinning the algorithm blocks the "alg: none" and algorithm-swap attacks.
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithIssuer(t.issuer),
		jwt.WithExpirationRequired(),
		jwt.WithLeeway(30*time.Second),
		jwt.WithTimeFunc(t.now),
	)
	if err != nil || c.Subject == "" {
		return Principal{}, ErrInvalidToken
	}
	role, err := ParseRole(string(c.Role))
	if err != nil {
		return Principal{}, ErrInvalidToken
	}
	return Principal{Subject: c.Subject, Role: role}, nil
}
