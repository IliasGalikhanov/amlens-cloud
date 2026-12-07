package app_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/memory"
)

var almaty = time.FixedZone("ALA", 5*3600)

type fixture struct {
	svc      *app.Service
	accounts *memory.Accounts
	scorer   *memory.Scorer
	clock    time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{accounts: memory.NewAccounts(), scorer: &memory.Scorer{}, clock: time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)}
	f.svc = app.NewService(memory.New(), f.accounts, f.scorer, almaty, app.WithClock(func() time.Time { return f.clock }))
	return f
}

// account registers an account in the directory with a daily limit in KZT.
func (f *fixture) account(t *testing.T, limit string, active bool) string {
	t.Helper()
	m, err := domain.ParseMoney(limit, domain.KZT)
	if err != nil {
		t.Fatal(err)
	}
	id := domain.NewID()
	f.accounts.Put(domain.AccountInfo{ID: id, Currency: domain.KZT, DailyLimit: m, CanTransact: active})
	return string(id)
}

func buy(account, amount string) app.CreateInput {
	return app.CreateInput{AccountID: account, Kind: "purchase", Amount: amount, Currency: "KZT", MerchantName: "Magnum"}
}

func (f *fixture) create(t *testing.T, in app.CreateInput) *domain.Transaction {
	t.Helper()
	res, err := f.svc.CreateTransaction(context.Background(), in)
	if err != nil {
		t.Fatal(err)
	}
	return res.Transaction
}

func TestCreateApprovedPurchase(t *testing.T) {
	f := newFixture(t)
	tx := f.create(t, buy(f.account(t, "100000", true), "1500"))
	if tx.Status() != domain.StatusApproved || tx.Amount().Amount() != "1500.00" {
		t.Fatalf("unexpected %+v", tx)
	}
}

func TestRejectedRequestsAreNotStored(t *testing.T) {
	f := newFixture(t)
	acc := f.account(t, "100000", true)
	ctx := context.Background()

	cases := map[string]app.CreateInput{
		"account_id": buy(string(domain.NewID()), "10"),
		"currency":   {AccountID: acc, Kind: "purchase", Amount: "10", Currency: "USD", MerchantName: "Magnum"},
		"counterparty_account_id": {AccountID: acc, Kind: "transfer", Amount: "10", Currency: "KZT",
			CounterpartyAccountID: string(domain.NewID())},
	}
	for field, in := range cases {
		var ve *domain.ValidationError
		if _, err := f.svc.CreateTransaction(ctx, in); !errors.As(err, &ve) || ve.Field != field {
			t.Errorf("%s: %v", field, err)
		}
	}
	if list, _ := f.svc.ListTransactions(ctx, app.ListInput{}); len(list) != 0 {
		t.Fatalf("rejected requests were stored: %d", len(list))
	}
}

func TestBlockedAccountIsDeclinedAndStored(t *testing.T) {
	f := newFixture(t)
	tx := f.create(t, buy(f.account(t, "100000", false), "10"))
	if tx.Status() != domain.StatusDeclined || tx.DeclineReason() != domain.ReasonAccountNotActive || tx.DecidedBy() != domain.SystemActor {
		t.Fatalf("got %s %q", tx.Status(), tx.DeclineReason())
	}
}

func TestTransferToBlockedCounterparty(t *testing.T) {
	f := newFixture(t)
	tx := f.create(t, app.CreateInput{AccountID: f.account(t, "100000", true), Kind: "transfer",
		Amount: "10", Currency: "KZT", CounterpartyAccountID: f.account(t, "1", false)})
	if tx.DeclineReason() != domain.ReasonCounterpartyNotActive {
		t.Fatalf("got %s %q", tx.Status(), tx.DeclineReason())
	}
}

func TestDailyLimit(t *testing.T) {
	f := newFixture(t)
	acc := f.account(t, "1000", true)

	f.create(t, buy(acc, "600"))
	if tx := f.create(t, buy(acc, "500")); tx.DeclineReason() != domain.ReasonDailyLimitExceeded {
		t.Fatalf("over limit: %s %q", tx.Status(), tx.DeclineReason())
	}
	// Declined attempts do not use up the limit.
	if tx := f.create(t, buy(acc, "400")); tx.Status() != domain.StatusApproved {
		t.Fatalf("exactly at limit: %s", tx.Status())
	}
	// The next bank day (Almaty midnight = 19:00 UTC) starts from zero.
	f.clock = time.Date(2026, 12, 7, 19, 0, 0, 0, time.UTC)
	if tx := f.create(t, buy(acc, "900")); tx.Status() != domain.StatusApproved {
		t.Fatalf("next day: %s", tx.Status())
	}
}

func TestDailyLimitHoldsUnderParallelRequests(t *testing.T) {
	f := newFixture(t)
	acc := f.account(t, "1000", true)

	var wg sync.WaitGroup
	results := make(chan domain.Status, 10)
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res, err := f.svc.CreateTransaction(context.Background(), buy(acc, "300"))
			if err != nil {
				t.Error(err)
				return
			}
			results <- res.Transaction.Status()
		}()
	}
	wg.Wait()
	close(results)
	approved := 0
	for st := range results {
		if st == domain.StatusApproved {
			approved++
		}
	}
	if approved != 3 {
		t.Fatalf("%d payments of 300 passed a 1000 limit, want 3", approved)
	}
}

func TestIdempotencyKey(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	in := buy(f.account(t, "100000", true), "1500")
	in.IdempotencyKey = "order-42"

	first, err := f.svc.CreateTransaction(ctx, in)
	if err != nil || first.Replayed {
		t.Fatal(err)
	}
	again, err := f.svc.CreateTransaction(ctx, in)
	if err != nil || !again.Replayed || again.Transaction.ID() != first.Transaction.ID() {
		t.Fatalf("replay: %v %+v", err, again)
	}
	in.Amount = "1600"
	if _, err := f.svc.CreateTransaction(ctx, in); !errors.Is(err, app.ErrIdempotencyConflict) {
		t.Fatalf("reused key with other body: %v", err)
	}
}

func TestAccountsOutageIsReported(t *testing.T) {
	f := newFixture(t)
	acc := f.account(t, "100000", true)
	outage := errors.New("accounts unavailable")
	f.accounts.Err = outage
	if _, err := f.svc.CreateTransaction(context.Background(), buy(acc, "10")); !errors.Is(err, outage) {
		t.Fatalf("got %v", err)
	}
}

func TestAnalystDecisions(t *testing.T) {
	f := newFixture(t)
	f.scorer.Fn = review(50)
	ctx := context.Background()
	acc := f.account(t, "100000", true)
	id := string(f.create(t, buy(acc, "10")).ID())

	tx, err := f.svc.DeclineTransaction(ctx, id, "analyst-7", "card testing pattern")
	if err != nil || tx.Status() != domain.StatusDeclined || tx.DecidedBy() != "analyst-7" {
		t.Fatalf("decline: %v", err)
	}
	if _, err := f.svc.ApproveTransaction(ctx, id, "analyst-7"); !errors.Is(err, domain.ErrAlreadyDecided) {
		t.Fatalf("approve after decline: %v", err)
	}
	if _, err := f.svc.GetTransaction(ctx, "nope"); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("bad id: %v", err)
	}

	list, err := f.svc.ListTransactions(ctx, app.ListInput{AccountID: acc, Status: "declined"})
	if err != nil || len(list) != 1 {
		t.Fatalf("list: %v %d", err, len(list))
	}
}

func review(score int) func(*domain.Transaction) (domain.RiskAssessment, error) {
	return func(*domain.Transaction) (domain.RiskAssessment, error) {
		return domain.RiskAssessment{Score: score, Decision: domain.RiskReview}, nil
	}
}

func TestScoringDecides(t *testing.T) {
	cases := map[domain.RiskDecision]domain.Status{
		domain.RiskApprove: domain.StatusApproved,
		domain.RiskReview:  domain.StatusReview,
		domain.RiskDecline: domain.StatusDeclined,
	}
	for decision, want := range cases {
		f := newFixture(t)
		f.scorer.Fn = func(*domain.Transaction) (domain.RiskAssessment, error) {
			return domain.RiskAssessment{Score: 70, Decision: decision}, nil
		}
		tx := f.create(t, buy(f.account(t, "100000", true), "10"))
		score, scored := tx.RiskScore()
		if tx.Status() != want || !scored || score != 70 {
			t.Errorf("%s: status %s score %d", decision, tx.Status(), score)
		}
	}
}

func TestScoringOutageSendsToReview(t *testing.T) {
	f := newFixture(t)
	f.scorer.Fn = func(*domain.Transaction) (domain.RiskAssessment, error) {
		return domain.RiskAssessment{}, errors.New("scoring down")
	}
	res, err := f.svc.CreateTransaction(context.Background(), buy(f.account(t, "100000", true), "10"))
	if err != nil {
		t.Fatal(err)
	}
	if tx := res.Transaction; tx.Status() != domain.StatusReview || tx.ReviewReason() != domain.ReviewScoringUnavailable || res.ScoringErr == nil {
		t.Fatalf("got %s %q %v", tx.Status(), tx.ReviewReason(), res.ScoringErr)
	}
}

func TestHardChecksWinOverScoring(t *testing.T) {
	f := newFixture(t)
	f.scorer.Fn = review(50)

	// A blocked account is declined without asking scoring.
	if tx := f.create(t, buy(f.account(t, "100000", false), "10")); tx.Status() != domain.StatusDeclined || f.scorer.Calls() != 0 {
		t.Fatalf("blocked: %s calls=%d", tx.Status(), f.scorer.Calls())
	}
	// Over the limit is declined even though scoring said review.
	acc := f.account(t, "100", true)
	f.create(t, buy(acc, "90"))
	if tx := f.create(t, buy(acc, "20")); tx.DeclineReason() != domain.ReasonDailyLimitExceeded {
		t.Fatalf("limit: %s %q", tx.Status(), tx.DeclineReason())
	}
}
