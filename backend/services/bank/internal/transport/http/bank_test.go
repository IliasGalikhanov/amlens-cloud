package http

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/infra/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/infra/security"
)

// fakeFraud decides like the default rules: large sums go to review, a
// casino is declined. down simulates a lost connection to the cloud.
type fakeFraud struct {
	mu       sync.Mutex
	down     bool
	verdicts map[string]domain.Verdict // by payment id
}

func (f *fakeFraud) OpenAccount(context.Context, string, string) (string, string, error) {
	return string(domain.NewID()), "AF000000000000000001", nil
}

func (f *fakeFraud) Submit(_ context.Context, p *domain.Payment) (domain.Verdict, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.down {
		return domain.Verdict{}, domain.ErrAntifraudUnavailable
	}
	if v, ok := f.verdicts[string(p.ID)]; ok {
		return v, nil
	}
	v := domain.Verdict{AntifraudID: string(p.ID), Status: domain.StatusCompleted}
	if p.Amount >= 500_000_00 {
		v.Status = domain.StatusReview
	}
	if strings.Contains(p.MerchantName, "Casino") {
		v.Status, v.RejectCode = domain.StatusRejected, domain.RejectSecurity
	}
	f.verdicts[string(p.ID)] = v
	return v, nil
}

func (f *fakeFraud) Check(_ context.Context, id string) (domain.Verdict, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.verdicts[id], nil
}

func (f *fakeFraud) set(change func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	change()
}

type bank struct {
	t     *testing.T
	h     http.Handler
	svc   *app.Service
	fraud *fakeFraud
	exec  func(sql string)
}

// newBank needs a real PostgreSQL, like the other repository tests:
//
//	TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/postgres go test ./services/bank/...
func newBank(t *testing.T) *bank {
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
	if _, err := pool.Exec(ctx, `DROP SCHEMA IF EXISTS bank CASCADE`); err != nil {
		t.Fatal(err)
	}
	if err := pg.Migrate(ctx, pool, postgres.Schema, postgres.Migrations()); err != nil {
		t.Fatal(err)
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	fraud := &fakeFraud{verdicts: map[string]domain.Verdict{}}
	svc, err := app.New(postgres.NewRepository(pool), fraud, security.NewBcrypt(4), 1_000_000_00, log)
	if err != nil {
		t.Fatal(err)
	}
	tokens, err := auth.NewTokens(strings.Repeat("s", 32), "minibank", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return &bank{t: t, svc: svc, fraud: fraud,
		h: NewRouter(Deps{Log: log, Probes: health.NewRegistry(time.Second), Bank: svc, Tokens: tokens, Metrics: metrics.New("bank")}),
		exec: func(sql string) {
			if _, err := pool.Exec(context.Background(), sql); err != nil {
				t.Fatal(err)
			}
		}}
}

type object = map[string]any

func (b *bank) call(token, method, path, key string, body any) (int, object) {
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(method, path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", key)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	b.h.ServeHTTP(rec, req)
	var out object
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func (b *bank) register(phone, name string) string {
	b.t.Helper()
	code, out := b.call("", "POST", "/api/v1/register", "", object{"phone": phone, "full_name": name, "pin": "1234"})
	if code != 201 {
		b.t.Fatalf("register: %d %v", code, out)
	}
	return out["access_token"].(string)
}

func (b *bank) wantMoney(token, balance, held string) {
	b.t.Helper()
	if _, me := b.call(token, "GET", "/api/v1/me", "", nil); me["balance"] != balance || me["held"] != held {
		b.t.Fatalf("balance %v held %v, want %s and %s", me["balance"], me["held"], balance, held)
	}
}

func errorCode(o object) any {
	e, _ := o["error"].(object)
	return e["code"]
}

const aliyaPhone, daniyarPhone = "+77010000001", "+77010000002"

func TestDefenseScenario(t *testing.T) {
	b := newBank(t)
	aliya, daniyar := b.register(aliyaPhone, "Aliya Serikova"), b.register(daniyarPhone, "Daniyar Kim")

	code, p := b.call(aliya, "POST", "/api/v1/transfers", "transfer-1", object{"phone": "87010000002", "amount": "5000"})
	if code != 201 || p["status"] != "completed" || p["title"] != "Daniyar K." {
		t.Fatalf("%d %v", code, p)
	}
	b.wantMoney(aliya, "995000.00", "0.00")
	b.wantMoney(daniyar, "1005000.00", "0.00")

	_, p = b.call(aliya, "POST", "/api/v1/transfers", "transfer-2", object{"phone": daniyarPhone, "amount": "600000"})
	if p["status"] != "review" {
		t.Fatalf("%v", p)
	}
	id := p["id"].(string)
	b.wantMoney(aliya, "995000.00", "600000.00")
	if code, _ := b.call(daniyar, "GET", "/api/v1/payments/"+id, "", nil); code != 404 {
		t.Fatalf("receiver sees a payment under review: %d", code)
	}
	if code, out := b.call(aliya, "POST", "/api/v1/purchases", "too-much-1", object{"merchant_name": "Shop", "amount": "400000"}); code != 409 || errorCode(out) != "insufficient_funds" {
		t.Fatalf("held money spent: %d %v", code, out)
	}

	if n, err := b.svc.SettlePending(context.Background()); n != 0 || err != nil {
		t.Fatalf("settled without a decision: %d %v", n, err)
	}
	b.fraud.set(func() { b.fraud.verdicts[id] = domain.Verdict{AntifraudID: id, Status: domain.StatusCompleted} })
	if n, err := b.svc.SettlePending(context.Background()); n != 1 || err != nil {
		t.Fatalf("%d %v", n, err)
	}
	b.wantMoney(aliya, "395000.00", "0.00")
	b.wantMoney(daniyar, "1605000.00", "0.00")

	_, p = b.call(aliya, "POST", "/api/v1/purchases", "casino-01", object{"merchant_name": "Casino Royal", "amount": "1000"})
	if p["status"] != "rejected" || p["reject_code"] != "security" {
		t.Fatalf("%v", p)
	}
	b.wantMoney(aliya, "395000.00", "0.00")

	_, list := b.call(daniyar, "GET", "/api/v1/payments", "", nil)
	items := list["items"].([]any)
	if len(items) != 2 || items[0].(object)["direction"] != "in" || items[0].(object)["title"] != "Aliya S." {
		t.Fatalf("history: %v", items)
	}
}

func TestLostConnectionIsRecovered(t *testing.T) {
	b := newBank(t)
	aliya := b.register(aliyaPhone, "Aliya Serikova")
	b.fraud.set(func() { b.fraud.down = true })
	body := object{"merchant_name": "Shop", "amount": "100"}
	code, p := b.call(aliya, "POST", "/api/v1/purchases", "purchase-1", body)
	if code != 201 || p["status"] != "processing" {
		t.Fatalf("%d %v", code, p)
	}
	b.wantMoney(aliya, "1000000.00", "100.00")

	// The app retries: same payment, no second hold.
	if _, again := b.call(aliya, "POST", "/api/v1/purchases", "purchase-1", body); again["id"] != p["id"] {
		t.Fatalf("duplicate payment %v", again)
	}
	b.wantMoney(aliya, "1000000.00", "100.00")
	if code, out := b.call(aliya, "POST", "/api/v1/purchases", "purchase-1", object{"merchant_name": "Shop", "amount": "200"}); code != 409 || errorCode(out) != "idempotency_conflict" {
		t.Fatalf("%d %v", code, out)
	}

	b.exec(`UPDATE bank.payments SET created_at = created_at - interval '1 minute'`)
	b.fraud.set(func() { b.fraud.down = false })
	if n, err := b.svc.SettlePending(context.Background()); n != 1 || err != nil {
		t.Fatalf("%d %v", n, err)
	}
	b.wantMoney(aliya, "999900.00", "0.00")
}

// Opposite transfers at the same time: no deadlock, no lost or created money.
func TestConcurrentTransfersKeepTheTotal(t *testing.T) {
	b := newBank(t)
	aliya, daniyar := b.register(aliyaPhone, "Aliya Serikova"), b.register(daniyarPhone, "Daniyar Kim")
	var wg sync.WaitGroup
	for i := range 40 {
		token, phone, amount := aliya, daniyarPhone, "300"
		if i%2 == 1 {
			token, phone, amount = daniyar, aliyaPhone, "100"
		}
		wg.Go(func() {
			code, p := b.call(token, "POST", "/api/v1/transfers", fmt.Sprintf("parallel-%d", i), object{"phone": phone, "amount": amount})
			if code != 201 || p["status"] != "completed" {
				t.Errorf("%d %v", code, p)
			}
		})
	}
	wg.Wait()
	b.wantMoney(aliya, "996000.00", "0.00")
	b.wantMoney(daniyar, "1004000.00", "0.00")
}

func TestConcurrentPaymentsCannotOverdraw(t *testing.T) {
	b := newBank(t)
	aliya := b.register(aliyaPhone, "Aliya Serikova")
	var wg sync.WaitGroup
	for i := range 10 {
		wg.Go(func() {
			b.call(aliya, "POST", "/api/v1/purchases", fmt.Sprintf("overdraw-%d", i), object{"merchant_name": "Shop", "amount": "300000"})
		})
	}
	wg.Wait()
	b.wantMoney(aliya, "100000.00", "0.00") // three of ten fit
}

func TestAccess(t *testing.T) {
	b := newBank(t)
	aliya, daniyar := b.register(aliyaPhone, "Aliya Serikova"), b.register(daniyarPhone, "Daniyar Kim")

	if code, _ := b.call("", "GET", "/api/v1/me", "", nil); code != 401 {
		t.Errorf("no token: %d", code)
	}
	if code, out := b.call("", "POST", "/api/v1/register", "", object{"phone": "87010000001", "full_name": "Other One", "pin": "1234"}); code != 409 || errorCode(out) != "phone_taken" {
		t.Errorf("same phone: %d %v", code, out)
	}
	_, p := b.call(aliya, "POST", "/api/v1/purchases", "private-1", object{"merchant_name": "Pharmacy", "amount": "10"})
	if code, _ := b.call(daniyar, "GET", "/api/v1/payments/"+p["id"].(string), "", nil); code != 404 {
		t.Errorf("stranger reads a payment: %d", code)
	}
	if code, _ := b.call(aliya, "POST", "/api/v1/transfers", "to-self-1", object{"phone": aliyaPhone, "amount": "10"}); code != 422 {
		t.Errorf("transfer to self: %d", code)
	}
	if code, _ := b.call(aliya, "POST", "/api/v1/purchases", "", object{"merchant_name": "Shop", "amount": "10"}); code != 422 {
		t.Errorf("no idempotency key: %d", code)
	}

	login := func(pin string) int {
		code, _ := b.call("", "POST", "/api/v1/login", "", object{"phone": aliyaPhone, "pin": pin})
		return code
	}
	if code := login("1234"); code != 200 {
		t.Errorf("login: %d", code)
	}
	for range domain.MaxPINAttempts {
		if code := login("9999"); code != 401 {
			t.Errorf("wrong pin: %d", code)
		}
	}
	if code := login("1234"); code != 429 {
		t.Errorf("not locked: %d", code)
	}
}
