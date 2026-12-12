// Package report sends what OCR read to transactions-service.
package report

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Result is the body of PUT /api/v1/receipts/{id}/result.
type Result struct {
	ObjectKey    string     `json:"object_key"`
	Readable     bool       `json:"readable"`
	Total        string     `json:"total,omitempty"`
	Currency     string     `json:"currency,omitempty"`
	IssuedAt     *time.Time `json:"issued_at,omitempty"`
	FiscalSign   string     `json:"fiscal_sign,omitempty"`
	SellerBIN    string     `json:"seller_bin,omitempty"`
	MerchantName string     `json:"merchant_name,omitempty"`
}

// Outcome says what transactions-service did with the result.
type Outcome string

const (
	// Stored: the verdict is saved; the answer carries the receipt status.
	Stored Outcome = "stored"
	// AlreadyDone: an earlier delivery was stored (409). Nothing to do.
	AlreadyDone Outcome = "already_done"
	// Rejected: the receipt is unknown or the data was refused (404/422).
	// Retrying cannot help, so the event is finished with a logged error.
	Rejected Outcome = "rejected"
)

// ErrRetry means transactions-service could not be reached or failed;
// the trigger should deliver the event again.
var ErrRetry = errors.New("transactions-service unavailable")

// Client calls transactions-service with a service token it signs itself
// with the shared JWT secret (kept in Lockbox, passed as an env variable).
type Client struct {
	BaseURL string
	Secret  string
	Issuer  string
	Subject string // "receipt-ocr"
	HTTP    *http.Client
	Now     func() time.Time
}

// Send reports the result. status is the receipt status for Stored.
func (c *Client) Send(ctx context.Context, receiptID string, r Result) (outcome Outcome, status string, err error) {
	body, _ := json.Marshal(r)
	req, err := http.NewRequestWithContext(ctx, http.MethodPut,
		strings.TrimRight(c.BaseURL, "/")+"/api/v1/receipts/"+url.PathEscape(receiptID)+"/result", bytes.NewReader(body))
	if err != nil {
		return "", "", err
	}
	token, err := c.token()
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.HTTP.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", ErrRetry, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))

	switch {
	case resp.StatusCode == http.StatusOK:
		var out struct {
			Status string `json:"status"`
		}
		_ = json.Unmarshal(raw, &out)
		return Stored, out.Status, nil
	case resp.StatusCode == http.StatusConflict:
		return AlreadyDone, "", nil
	case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusUnprocessableEntity:
		return Rejected, "", fmt.Errorf("transactions-service refused the result: HTTP %d %s", resp.StatusCode, snippet(raw))
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		// A wrong secret is a deployment mistake; retrying lets it recover
		// once fixed instead of silently losing receipts.
		return "", "", fmt.Errorf("%w: HTTP %d, check JWT_SECRET", ErrRetry, resp.StatusCode)
	default:
		return "", "", fmt.Errorf("%w: HTTP %d %s", ErrRetry, resp.StatusCode, snippet(raw))
	}
}

// token signs a short HS256 JWT with role "service".
func (c *Client) token() (string, error) {
	if len(c.Secret) < 32 {
		return "", errors.New("JWT_SECRET must be at least 32 bytes")
	}
	now := time.Now
	if c.Now != nil {
		now = c.Now
	}
	n := now().Unix()
	enc := func(v interface{}) string {
		b, _ := json.Marshal(v)
		return base64.RawURLEncoding.EncodeToString(b)
	}
	unsigned := enc(map[string]string{"alg": "HS256", "typ": "JWT"}) + "." + enc(map[string]interface{}{
		"iss": c.Issuer, "sub": c.Subject, "role": "service", "iat": n, "nbf": n, "exp": n + 300,
	})
	mac := hmac.New(sha256.New, []byte(c.Secret))
	mac.Write([]byte(unsigned))
	return unsigned + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}

func snippet(b []byte) string {
	s := strings.TrimSpace(string(b))
	if len(s) > 200 {
		s = s[:200]
	}
	return s
}
