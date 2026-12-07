package app_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/memory"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/security"
)

func newAuth(t *testing.T) (*app.AuthService, *auth.Tokens) {
	t.Helper()
	tokens, err := auth.NewTokens("test-secret-that-is-at-least-32-bytes-long", "antifraud", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	s, err := app.NewAuthService(memory.NewUsers(), security.NewBcrypt(bcrypt.MinCost), security.TokenIssuer{Tokens: tokens})
	if err != nil {
		t.Fatal(err)
	}
	return s, tokens
}

func TestCreateUserAndLogin(t *testing.T) {
	ctx := context.Background()
	s, tokens := newAuth(t)

	u, err := s.CreateUser(ctx, app.CreateUserInput{Email: "Analyst@Bank.kz", Password: "long enough pw", Role: "analyst"})
	if err != nil {
		t.Fatal(err)
	}
	if u.PasswordHash() == "long enough pw" {
		t.Fatal("password stored in clear text")
	}

	res, err := s.Login(ctx, "analyst@bank.kz", "long enough pw")
	if err != nil {
		t.Fatal(err)
	}
	p, err := tokens.Verify(res.Token)
	if err != nil || p.Subject != string(u.ID()) || p.Role != auth.RoleAnalyst {
		t.Fatalf("token: %+v %v", p, err)
	}

	me, err := s.CurrentUser(ctx, p.Subject)
	if err != nil || me.Email() != "analyst@bank.kz" {
		t.Fatalf("me: %v", err)
	}
}

func TestLoginFailuresLookTheSame(t *testing.T) {
	ctx := context.Background()
	s, _ := newAuth(t)
	if _, err := s.CreateUser(ctx, app.CreateUserInput{Email: "a@bank.kz", Password: "long enough pw", Role: "admin"}); err != nil {
		t.Fatal(err)
	}
	for name, creds := range map[string][2]string{
		"wrong password": {"a@bank.kz", "wrong password"},
		"unknown email":  {"nobody@bank.kz", "long enough pw"},
		"bad email":      {"not-an-email", "long enough pw"},
	} {
		if _, err := s.Login(ctx, creds[0], creds[1]); !errors.Is(err, domain.ErrInvalidCredentials) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestCreateUserValidation(t *testing.T) {
	ctx := context.Background()
	s, _ := newAuth(t)
	cases := map[string]app.CreateUserInput{
		"email":    {Email: "bad", Password: "long enough pw", Role: "admin"},
		"role":     {Email: "a@bank.kz", Password: "long enough pw", Role: "service"},
		"password": {Email: "a@bank.kz", Password: "short", Role: "admin"},
	}
	for field, in := range cases {
		var ve *domain.ValidationError
		if _, err := s.CreateUser(ctx, in); !errors.As(err, &ve) || ve.Field != field {
			t.Errorf("%s: %v", field, err)
		}
	}
}

func TestEnsureAdminIsIdempotent(t *testing.T) {
	ctx := context.Background()
	s, _ := newAuth(t)
	created, err := s.EnsureAdmin(ctx, "admin@bank.kz", "long enough pw")
	if err != nil || !created {
		t.Fatalf("first: %v %v", created, err)
	}
	created, err = s.EnsureAdmin(ctx, "admin@bank.kz", "another password")
	if err != nil || created {
		t.Fatalf("second: %v %v", created, err)
	}
	// The original password is kept: configuration does not overwrite it.
	if _, err := s.Login(ctx, "admin@bank.kz", "long enough pw"); err != nil {
		t.Fatal(err)
	}
}
