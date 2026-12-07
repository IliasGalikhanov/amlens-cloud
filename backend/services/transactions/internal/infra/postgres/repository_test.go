package postgres_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/postgres"
)

// Needs TEST_DATABASE_URL, see the accounts repository tests.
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
	if _, err := pool.Exec(ctx, `DROP SCHEMA IF EXISTS transactions CASCADE`); err != nil {
		t.Fatal(err)
	}
	if err := pg.Migrate(ctx, pool, postgres.Schema, postgres.Migrations()); err != nil {
		t.Fatal(err)
	}
	return postgres.NewRepository(pool)
}

var day = domain.DayOf(time.Now(), time.UTC)

func purchase(t *testing.T, account domain.ID, amount, key string) *domain.Transaction {
	t.Helper()
	m, _ := domain.ParseMoney(amount, domain.KZT)
	tx, err := domain.New(domain.NewParams{ID: domain.NewID(), AccountID: account, Kind: domain.KindPurchase,
		Amount: m, MerchantName: "Magnum", IdempotencyKey: key, Now: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	return tx
}

func noDecision(*domain.Transaction, int64) {}

func TestAddGetAndIdempotency(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	acc := domain.NewID()

	tx := purchase(t, acc, "1500.50", "order-1")
	if err := repo.Add(ctx, tx, day, noDecision); err != nil {
		t.Fatal(err)
	}
	got, err := repo.Get(ctx, tx.ID())
	if err != nil || got.Amount() != tx.Amount() || got.MerchantName() != "Magnum" ||
		got.CounterpartyID() != "" || !got.CreatedAt().Equal(tx.CreatedAt()) {
		t.Fatalf("round trip: %v %+v", err, got)
	}

	if err := repo.Add(ctx, purchase(t, acc, "1", "order-1"), day, noDecision); !errors.Is(err, domain.ErrDuplicateKey) {
		t.Fatalf("duplicate key: %v", err)
	}
	// The same key on another account is a different request.
	if err := repo.Add(ctx, purchase(t, domain.NewID(), "1", "order-1"), day, noDecision); err != nil {
		t.Fatal(err)
	}
	// Many transactions without a key are fine (NULLs are distinct).
	for range 2 {
		if err := repo.Add(ctx, purchase(t, acc, "1", ""), day, noDecision); err != nil {
			t.Fatal(err)
		}
	}
	byKey, err := repo.GetByIdempotencyKey(ctx, acc, "order-1")
	if err != nil || byKey.ID() != tx.ID() {
		t.Fatalf("by key: %v", err)
	}
}

func TestTransferRoundTrip(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	m, _ := domain.ParseMoney("10", domain.KZT)
	cp := domain.NewID()
	tx, _ := domain.New(domain.NewParams{ID: domain.NewID(), AccountID: domain.NewID(), Kind: domain.KindTransfer,
		Amount: m, CounterpartyID: cp, Now: time.Now()})
	if err := repo.Add(ctx, tx, day, noDecision); err != nil {
		t.Fatal(err)
	}
	got, _ := repo.Get(ctx, tx.ID())
	if got.CounterpartyID() != cp || got.IdempotencyKey() != "" {
		t.Fatalf("got %+v", got)
	}
}

func TestDailyLimitUnderParallelAdds(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	acc := domain.NewID()
	const limit = 100_000 // 1000.00 KZT

	var wg sync.WaitGroup
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			err := repo.Add(ctx, purchase(t, acc, "300", ""), day, func(tx *domain.Transaction, spent int64) {
				if spent+tx.Amount().Minor() > limit {
					_ = tx.Decline(domain.ReasonDailyLimitExceeded, domain.SystemActor, time.Now())
				}
			})
			if err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()

	pending, _ := repo.List(ctx, domain.ListFilter{AccountID: acc, Status: domain.StatusPending, Limit: 50})
	declined, _ := repo.List(ctx, domain.ListFilter{AccountID: acc, Status: domain.StatusDeclined, Limit: 50})
	if len(pending) != 3 || len(declined) != 7 {
		t.Fatalf("pending=%d declined=%d, want 3 and 7", len(pending), len(declined))
	}
}

func TestUpdateDecision(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	tx := purchase(t, domain.NewID(), "10", "")
	if err := repo.Add(ctx, tx, day, noDecision); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Update(ctx, tx.ID(), func(x *domain.Transaction) error {
		return x.Decline("manual review", "analyst-1", time.Now())
	}); err != nil {
		t.Fatal(err)
	}
	got, _ := repo.Get(ctx, tx.ID())
	if got.Status() != domain.StatusDeclined || got.DecidedBy() != "analyst-1" || got.DeclineReason() != "manual review" {
		t.Fatalf("got %+v", got)
	}
	if _, err := repo.Update(ctx, domain.NewID(), func(*domain.Transaction) error { return nil }); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("missing: %v", err)
	}
}

func TestRiskFieldsRoundTrip(t *testing.T) {
	repo := newRepo(t)
	ctx := context.Background()
	scored := purchase(t, domain.NewID(), "10", "")
	if err := repo.Add(ctx, scored, day, func(tx *domain.Transaction, _ int64) {
		_ = tx.ApplyRisk(domain.RiskAssessment{Score: 55, Decision: domain.RiskReview}, time.Now())
	}); err != nil {
		t.Fatal(err)
	}
	unscored := purchase(t, domain.NewID(), "10", "")
	if err := repo.Add(ctx, unscored, day, noDecision); err != nil {
		t.Fatal(err)
	}

	got, _ := repo.Get(ctx, scored.ID())
	if score, ok := got.RiskScore(); !ok || score != 55 || got.Status() != domain.StatusReview || got.ReviewReason() != domain.ReviewRiskScore {
		t.Fatalf("scored: %d %v %s %q", score, ok, got.Status(), got.ReviewReason())
	}
	got, _ = repo.Get(ctx, unscored.ID())
	if _, ok := got.RiskScore(); ok {
		t.Fatal("unscored transaction has a score")
	}
}

func TestReceiptsRoundTrip(t *testing.T) {
	repo := newRepo(t)
	receipts := postgres.NewReceipts(repo.Pool())
	ctx := context.Background()

	tx := purchase(t, domain.NewID(), "1500", "")
	if err := repo.Add(ctx, tx, day, noDecision); err != nil {
		t.Fatal(err)
	}
	rc, err := domain.NewReceipt(domain.NewID(), tx, "image/jpeg", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if err := receipts.Create(ctx, rc); err != nil {
		t.Fatal(err)
	}
	again, _ := domain.NewReceipt(domain.NewID(), tx, "image/jpeg", time.Now())
	if err := receipts.Create(ctx, again); !errors.Is(err, domain.ErrReceiptExists) {
		t.Fatalf("second receipt: %v", err)
	}

	got, err := receipts.GetByTransaction(ctx, tx.ID())
	if err != nil || got.Status() != domain.ReceiptAwaitingUpload || got.Extracted().HasTotal || !got.ProcessedAt().IsZero() {
		t.Fatalf("awaiting: %v %+v", err, got)
	}

	total, _ := domain.ParseMoney("1499", domain.KZT)
	issued := tx.CreatedAt().Add(-time.Minute)
	updated, err := receipts.Update(ctx, rc.ID(), func(r *domain.Receipt) error {
		return r.Verify(r.ObjectKey(), domain.ReceiptData{Total: total, HasTotal: true, IssuedAt: issued,
			FiscalSign: "0123456789", SellerBIN: "900101300017", MerchantName: "MAGNUM"}, tx, time.Now())
	})
	if err != nil {
		t.Fatal(err)
	}
	got, _ = receipts.Get(ctx, rc.ID())
	d := got.Extracted()
	if got.Status() != domain.ReceiptMismatch || got.Mismatches()[0] != domain.MismatchAmount ||
		d.Total != total || !d.IssuedAt.Equal(issued.Truncate(time.Microsecond)) || d.SellerBIN != "900101300017" ||
		!got.ProcessedAt().Equal(updated.ProcessedAt()) {
		t.Fatalf("after verify: %+v %+v", got, d)
	}
}
