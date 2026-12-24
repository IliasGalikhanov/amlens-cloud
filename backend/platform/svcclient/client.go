// Package svcclient calls other services over REST.
//
// It adds the service token and X-Request-ID, bounds every call with a
// timeout and retries on network errors and 502/503/504. A
// retry usually lands on another pod, so deleting one pod during the
// failover demo does not surface as an error to the user.
package svcclient

import (
	"bytes"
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
	observe func(status int, err error, d time.Duration)
}

// Option customises a Client.
type Option func(*Client)

// WithRetries sets how many times a failed GET is repeated and the first pause.
func WithRetries(n int, backoff time.Duration) Option {
	return func(c *Client) { c.retries, c.backoff = n, backoff }
}

// WithObserver is called after every attempt, e.g. to count calls in
// metrics. status is 0 when no answer arrived.
func WithObserver(f func(status int, err error, d time.Duration)) Option {
	return func(c *Client) { c.observe = f }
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
	return c.call(ctx, http.MethodGet, path, nil, nil, out)
}

// PostJSON sends in as JSON and decodes the answer into out. It is retried
// like GET, so only use it for endpoints that are idempotent (for example
// keyed by a transaction id).
func (c *Client) PostJSON(ctx context.Context, path string, in, out any) error {
	return c.post(ctx, path, nil, in, out)
}

// PostJSONKeyed is PostJSON with an Idempotency-Key header, for endpoints
// that use it to recognise a repeat.
func (c *Client) PostJSONKeyed(ctx context.Context, path, key string, in, out any) error {
	return c.post(ctx, path, map[string]string{"Idempotency-Key": key}, in, out)
}

func (c *Client) post(ctx context.Context, path string, headers map[string]string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	return c.call(ctx, http.MethodPost, path, headers, body, out)
}

func (c *Client) call(ctx context.Context, method, path string, headers map[string]string, body []byte, out any) error {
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
		start := time.Now()
		err := c.do(ctx, method, path, headers, body, out)
		if c.observe != nil {
			status := 200
			var se *StatusError
			var ne *networkError
			switch {
			case errors.As(err, &se):
				status = se.Status
			case errors.As(err, &ne):
				status = 0
			}
			c.observe(status, err, time.Since(start))
		}
		if err == nil || !retryable(err) {
			return err
		}
		lastErr = err
	}
	return fmt.Errorf("%w: %v", ErrUnavailable, lastErr)
}

func (c *Client) do(ctx context.Context, method, path string, headers map[string]string, body []byte, out any) error {
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, reader)
	if err != nil {
		return err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	token, err := c.tokens.Token()
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	for name, v := range headers {
		req.Header.Set(name, v)
	}
	if id := httpserver.RequestIDFrom(ctx); id != "" {
		req.Header.Set(httpserver.RequestIDHeader, id)
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return &networkError{err}
	}
	defer resp.Body.Close()
	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return &networkError{err}
	}

	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		var e struct {
			Error struct {
				Code string `json:"code"`
			} `json:"error"`
		}
		_ = json.Unmarshal(respBody, &e)
		return &StatusError{Status: resp.StatusCode, Code: e.Error.Code}
	}
	if err := json.Unmarshal(respBody, out); err != nil {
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
