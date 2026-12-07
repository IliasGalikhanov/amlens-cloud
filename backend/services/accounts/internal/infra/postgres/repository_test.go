package postgres_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/postgres"
)

// These tests need a real PostgreSQL. Run, for example:
//
//	docker run --rm -d -p 55432:5432 -e POSTGRES_PASSWORD=test postgres:17
//	TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/postgres go test ./...
//
// Without TEST_DATABASE_URL they are skipped.
func newRepo(t *testing.T) *postgres.Repository {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pg.Open(ctx, pg.Config{URL: url})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	if _, err := pool.Exec(ctx, `DROP SCHEMA IF EXISTS accounts CASCADE`); err != nil {
		t.Fatal(err)
	}
	// Two concurrent runs prove the advisory lock: no "already exists" errors.
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- pg.Migrate(ctx, pool, postgres.Schema, postgres.Migrations())
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	return postgres.NewRepository(pool)
}

func newAccount(t *testing.T, number string, created time.Time) *domain.Account {
	t.Helper()
	limit, _ := domain.ParseMoney("500000.25", domain.KZT)
	a, err := domain.Open(domain.OpenParams{
		ID: domain.NewID(), Number: domain.Number(number), HolderName: "Aigerim Sadykova",
		HolderIIN: "900101300017", DailyLimit: limit, Now: created,
	})
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func TestRepositoryRoundTrip(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	created := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

	a := newAccount(t, "AF000000000000000001", created)
	if err := repo.Create(ctx, a); err != nil {
		t.Fatal(err)
	}
	if err := repo.Create(ctx, newAccount(t, "AF000000000000000001", created)); !errors.Is(err, domain.ErrNumberTaken) {
		t.Fatalf("duplicate number: %v", err)
	}

	got, err := repo.Get(ctx, a.ID())
	if err != nil {
		t.Fatal(err)
	}
	if got.Number() != a.Number() || got.DailyLimit() != a.DailyLimit() || !got.CreatedAt().Equal(created) {
		t.Fatalf("round trip mismatch: %+v vs %+v", got, a)
	}
	if _, err := repo.Get(ctx, domain.NewID()); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("missing: %v", err)
	}
}

func TestRepositoryUpdateAndRollback(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	a := newAccount(t, "AF000000000000000002", time.Now())
	if err := repo.Create(ctx, a); err != nil {
		t.Fatal(err)
	}

	later := time.Now().Add(time.Minute)
	if _, err := repo.Update(ctx, a.ID(), func(acc *domain.Account) error {
		return acc.Block("card testing pattern", later)
	}); err != nil {
		t.Fatal(err)
	}
	// A failing change must not be saved.
	if _, err := repo.Update(ctx, a.ID(), func(acc *domain.Account) error {
		_ = acc.Unblock(later)
		return errors.New("abort")
	}); err == nil {
		t.Fatal("expected error")
	}

	got, _ := repo.Get(ctx, a.ID())
	if got.Status() != domain.StatusBlocked || got.BlockReason() != "card testing pattern" {
		t.Fatalf("state after rollback: %s %q", got.Status(), got.BlockReason())
	}
}

func TestRepositoryConcurrentUpdatesAreSerialised(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	a := newAccount(t, "AF000000000000000003", time.Now())
	if err := repo.Create(ctx, a); err != nil {
		t.Fatal(err)
	}

	// Ten parallel blocks: with the row lock exactly one wins.
	var (
		wg      sync.WaitGroup
		mu      sync.Mutex
		success int
	)
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := repo.Update(ctx, a.ID(), func(acc *domain.Account) error {
				return acc.Block("parallel block", time.Now())
			})
			if err == nil {
				mu.Lock()
				success++
				mu.Unlock()
			} else if !errors.Is(err, domain.ErrAlreadyBlocked) {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if success != 1 {
		t.Fatalf("%d updates won, want 1", success)
	}
}

func TestRepositoryListFilters(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	base := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	for i, n := range []string{"AF000000000000000011", "AF000000000000000012", "AF000000000000000013"} {
		if err := repo.Create(ctx, newAccount(t, n, base.Add(time.Duration(i)*time.Hour))); err != nil {
			t.Fatal(err)
		}
	}

	all, err := repo.List(ctx, domain.ListFilter{Limit: 10})
	if err != nil || len(all) != 3 || all[0].Number() != "AF000000000000000013" {
		t.Fatalf("list newest first: %v, %d", err, len(all))
	}
	page, _ := repo.List(ctx, domain.ListFilter{Limit: 1, Offset: 1})
	if len(page) != 1 || page[0].Number() != "AF000000000000000012" {
		t.Fatalf("page: %+v", page)
	}
	blocked, _ := repo.List(ctx, domain.ListFilter{Status: domain.StatusBlocked, Limit: 10})
	byIIN, _ := repo.List(ctx, domain.ListFilter{HolderIIN: "900101300017", Limit: 10})
	if len(blocked) != 0 || len(byIIN) != 3 {
		t.Fatalf("blocked=%d byIIN=%d", len(blocked), len(byIIN))
	}
}
