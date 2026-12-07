package report

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const secret = "test-secret-that-is-at-least-32-bytes-long"

// verify checks the token the way transactions-service does (HS256 + claims).
func verify(t *testing.T, header string) map[string]any {
	t.Helper()
	parts := strings.Split(strings.TrimPrefix(header, "Bearer "), ".")
	if len(parts) != 3 {
		t.Fatalf("token: %q", header)
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(parts[0] + "." + parts[1]))
	if base64.RawURLEncoding.EncodeToString(mac.Sum(nil)) != parts[2] {
		t.Fatal("bad signature")
	}
	raw, _ := base64.RawURLEncoding.DecodeString(parts[1])
	var claims map[string]any
	_ = json.Unmarshal(raw, &claims)
	return claims
}

func TestSendOutcomes(t *testing.T) {
	var status int
	var claims map[string]any
	var body Result
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims = verify(t, r.Header.Get("Authorization"))
		_ = json.NewDecoder(r.Body).Decode(&body)
		if r.Method != http.MethodPut || r.URL.Path != "/api/v1/receipts/r-1/result" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"status":"verified"}`))
	}))
	defer srv.Close()

	c := &Client{BaseURL: srv.URL + "/", Secret: secret, Issuer: "antifraud", Subject: "receipt-ocr", HTTP: srv.Client()}
	ctx := context.Background()

	status = 200
	outcome, st, err := c.Send(ctx, "r-1", Result{ObjectKey: "k", Readable: true, Total: "1500.00", Currency: "KZT"})
	if err != nil || outcome != Stored || st != "verified" || claims["role"] != "service" || claims["iss"] != "antifraud" || body.Total != "1500.00" {
		t.Fatalf("200: %v %s %s %v %+v", err, outcome, st, claims, body)
	}

	cases := map[int]struct {
		outcome Outcome
		retry   bool
	}{
		409: {AlreadyDone, false},
		404: {Rejected, false},
		422: {Rejected, false},
		401: {"", true},
		503: {"", true},
	}
	for code, want := range cases {
		status = code
		outcome, _, err := c.Send(ctx, "r-1", Result{ObjectKey: "k"})
		if outcome != want.outcome || errors.Is(err, ErrRetry) != want.retry {
			t.Errorf("%d: outcome %q err %v", code, outcome, err)
		}
	}
}

func TestSendUnreachableIsRetry(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	url := srv.URL
	srv.Close()
	c := &Client{BaseURL: url, Secret: secret, Issuer: "antifraud", Subject: "receipt-ocr", HTTP: http.DefaultClient}
	if _, _, err := c.Send(context.Background(), "r", Result{}); !errors.Is(err, ErrRetry) {
		t.Fatalf("got %v", err)
	}
	c.Secret = "short"
	if _, _, err := c.Send(context.Background(), "r", Result{}); err == nil {
		t.Fatal("short secret accepted")
	}
}
