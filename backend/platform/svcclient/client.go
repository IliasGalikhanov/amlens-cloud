// Package svcclient calls other services over REST.
//
// It adds the service token and X-Request-ID, bounds every call with a
// timeout and retries GET requests on network errors and 502/503/504. A
// retry usually lands on another pod, so deleting one pod during the
// failover demo does not surface as an error to the user.
package svcclient

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
)

// TokenSource returns a bearer token; auth.ServiceToken implements it.
type TokenSource interface {
	Token() (string, error)
}

// Client calls one service.
type Client struct {
	baseURL string
	http    *http.Client
	tokens  TokenSource
	retries int
	backoff time.Duration
}

// Option customises a Client.
type Option func(*Client)

// WithRetries sets how many times a failed GET is repeated and the first pause.
func WithRetries(n int, backoff time.Duration) Option {
	return func(c *Client) { c.retries, c.backoff = n, backoff }
}

// WithHTTPClient replaces the HTTP client; used in tests.
func WithHTTPClient(h *http.Client) Option { return func(c *Client) { c.http = h } }

// New creates a client for baseURL such as http://accounts-service:8080.
func New(baseURL string, tokens TokenSource, timeout time.Duration, opts ...Option) *Client {
	c := &Client{
		baseURL: strings.TrimRight(baseURL, "/"),
		http:    &http.Client{Timeout: timeout},
		tokens:  tokens,
		retries: 2,
		backoff: 100 * time.Millisecond,
	}
	for _, o := range opts {
		o(c)
	}
	return c
}

// StatusError is a non-2xx answer from the other service.
type StatusError struct {
	Status int
	Code   string // error.code from the response body, if any
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("remote returned %d %s", e.Status, e.Code)
}

// ErrUnavailable means the service could not be reached or kept failing.
var ErrUnavailable = errors.New("service unavailable")

// GetJSON fetches path and decodes the JSON answer into out.
func (c *Client) GetJSON(ctx context.Context, path string, out any) error {
	delay := c.backoff
	var lastErr error
	for attempt := 0; attempt <= c.retries; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return fmt.Errorf("%w: %v", ErrUnavailable, ctx.Err())
			case <-time.After(delay):
			}
			delay *= 3
		}
		err := c.get(ctx, path, out)
		if err == nil || !retryable(err) {
			return err
		}
		lastErr = err
	}
	return fmt.Errorf("%w: %v", ErrUnavailable, lastErr)
}

func (c *Client) get(ctx context.Context, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return err
	}
	token, err := c.tokens.Token()
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	if id := httpserver.RequestIDFrom(ctx); id != "" {
		req.Header.Set(httpserver.RequestIDHeader, id)
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return &networkError{err}
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return &networkError{err}
	}

	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		var e struct {
			Error struct {
				Code string `json:"code"`
			} `json:"error"`
		}
		_ = json.Unmarshal(body, &e)
		return &StatusError{Status: resp.StatusCode, Code: e.Error.Code}
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("decode response: %w", err)
	}
	return nil
}

type networkError struct{ err error }

func (e *networkError) Error() string { return e.err.Error() }
func (e *networkError) Unwrap() error { return e.err }

func retryable(err error) bool {
	var ne *networkError
	if errors.As(err, &ne) {
		return true
	}
	var se *StatusError
	if errors.As(err, &se) {
		switch se.Status {
		case http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
			return true
		}
	}
	return false
}
