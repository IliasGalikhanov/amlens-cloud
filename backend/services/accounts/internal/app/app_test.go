package app_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/memory"
)

const iin = "900101300017"

var clock = time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

func newService(t *testing.T, numbers ...domain.Number) *app.Service {
	t.Helper()
	i := 0
	nextNumber := func() domain.Number {
		if i < len(numbers) {
			i++
			return numbers[i-1]
		}
		i++
		return domain.Number(fmt.Sprintf("AF%018d", i))
	}
	return app.NewService(memory.New(),
		app.WithClock(func() time.Time { return clock }),
		app.WithIDs(domain.NewID, nextNumber),
	)
}

func open(t *testing.T, s *app.Service) *domain.Account {
	t.Helper()
	a, err := s.OpenAccount(context.Background(), app.OpenAccountInput{
		HolderName: "Aigerim Sadykova", HolderIIN: iin, Currency: "kzt", DailyLimit: "500000",
	})
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func TestOpenAccount(t *testing.T) {
	s := newService(t)
	a := open(t, s)
	if a.Currency() != domain.KZT || a.DailyLimit().Amount() != "500000.00" || !a.CreatedAt().Equal(clock) {
		t.Fatalf("unexpected account %+v", a)
	}

	got, err := s.GetAccount(context.Background(), string(a.ID()))
	if err != nil || got.Number() != a.Number() {
		t.Fatalf("get: %v", err)
	}
}

func TestOpenAccountValidation(t *testing.T) {
	s := newService(t)
	cases := map[string]app.OpenAccountInput{
		"holder_iin":  {HolderName: "Aigerim", HolderIIN: "123", Currency: "KZT", DailyLimit: "1"},
		"currency":    {HolderName: "Aigerim", HolderIIN: iin, Currency: "BTC", DailyLimit: "1"},
		"daily_limit": {HolderName: "Aigerim", HolderIIN: iin, Currency: "KZT", DailyLimit: "abc"},
		"holder_name": {HolderName: "A", HolderIIN: iin, Currency: "KZT", DailyLimit: "1"},
	}
	for field, in := range cases {
		_, err := s.OpenAccount(context.Background(), in)
		var ve *domain.ValidationError
		if !errors.As(err, &ve) || ve.Field != field {
			t.Errorf("%s: got %v", field, err)
		}
	}
}

func TestOpenAccountRetriesNumberCollision(t *testing.T) {
	dup := domain.Number("AF000000000000000777")
	s := newService(t, dup, dup, "AF000000000000000888")
	first := open(t, s)
	second := open(t, s)
	if first.Number() != dup || second.Number() != "AF000000000000000888" {
		t.Fatalf("numbers: %s, %s", first.Number(), second.Number())
	}
}

func TestGetUnknownOrMalformedID(t *testing.T) {
	s := newService(t)
	for _, id := range []string{"not-a-uuid", string(domain.NewID())} {
		if _, err := s.GetAccount(context.Background(), id); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("GetAccount(%q) = %v", id, err)
		}
	}
}

func TestBlockUnblockClose(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	id := string(open(t, s).ID())

	a, err := s.BlockAccount(ctx, id, "chargeback fraud")
	if err != nil || a.Status() != domain.StatusBlocked {
		t.Fatalf("block: %v", err)
	}
	if _, err := s.BlockAccount(ctx, id, "again"); !errors.Is(err, domain.ErrAlreadyBlocked) {
		t.Fatalf("double block: %v", err)
	}
	if a, err = s.UnblockAccount(ctx, id); err != nil || a.Status() != domain.StatusActive {
		t.Fatalf("unblock: %v", err)
	}
	if a, err = s.CloseAccount(ctx, id); err != nil || a.Status() != domain.StatusClosed {
		t.Fatalf("close: %v", err)
	}
}

func TestFailedChangeIsNotSaved(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	id := string(open(t, s).ID())

	if _, err := s.ChangeDailyLimit(ctx, id, "-5"); err == nil {
		t.Fatal("bad amount accepted")
	}
	a, _ := s.GetAccount(ctx, id)
	if a.DailyLimit().Amount() != "500000.00" {
		t.Fatalf("limit changed by a failed update: %s", a.DailyLimit())
	}
	if a, err := s.ChangeDailyLimit(ctx, id, "1000.50"); err != nil || a.DailyLimit().Amount() != "1000.50" {
		t.Fatalf("change: %v", err)
	}
}

func TestListAccountsFiltersAndPages(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	for range 3 {
		open(t, s)
	}
	blocked := open(t, s)
	if _, err := s.BlockAccount(ctx, string(blocked.ID()), "manual review"); err != nil {
		t.Fatal(err)
	}

	all, _ := s.ListAccounts(ctx, app.ListAccountsInput{})
	onlyBlocked, _ := s.ListAccounts(ctx, app.ListAccountsInput{Status: "blocked"})
	page, _ := s.ListAccounts(ctx, app.ListAccountsInput{Limit: 2, Offset: 3})
	if len(all) != 4 || len(onlyBlocked) != 1 || len(page) != 1 {
		t.Fatalf("all=%d blocked=%d page=%d", len(all), len(onlyBlocked), len(page))
	}
	if _, err := s.ListAccounts(ctx, app.ListAccountsInput{Status: "deleted"}); err == nil {
		t.Fatal("bad status accepted")
	}
}
