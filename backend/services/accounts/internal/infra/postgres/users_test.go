package postgres_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/postgres"
)

func TestUsersRoundTrip(t *testing.T) {
	repo := newRepo(t) // migrates the schema
	users := postgres.NewUsers(repo.Pool())
	ctx := context.Background()

	u := domain.NewUser(domain.NewID(), "analyst@bank.kz", "$2a$04$hash", domain.UserRoleAnalyst, time.Now())
	if err := users.Create(ctx, u); err != nil {
		t.Fatal(err)
	}
	dup := domain.NewUser(domain.NewID(), "analyst@bank.kz", "x", domain.UserRoleAdmin, time.Now())
	if err := users.Create(ctx, dup); !errors.Is(err, domain.ErrEmailTaken) {
		t.Fatalf("duplicate email: %v", err)
	}

	byEmail, err := users.GetByEmail(ctx, "analyst@bank.kz")
	if err != nil || byEmail.ID() != u.ID() || byEmail.Role() != domain.UserRoleAnalyst || !byEmail.CreatedAt().Equal(u.CreatedAt()) {
		t.Fatalf("by email: %+v %v", byEmail, err)
	}
	if _, err := users.GetByID(ctx, u.ID()); err != nil {
		t.Fatal(err)
	}
	if _, err := users.GetByEmail(ctx, "nobody@bank.kz"); !errors.Is(err, domain.ErrUserNotFound) {
		t.Fatalf("missing: %v", err)
	}
}
