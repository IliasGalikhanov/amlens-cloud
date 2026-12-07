package yc

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// ErrTooLarge means the object exceeds the size the caller accepts.
var ErrTooLarge = errors.New("object is too large")

// Storage reads and writes Object Storage objects with an IAM token
// (header X-YaCloud-SubjectToken), so the function needs no access keys.
type Storage struct {
	Endpoint string // https://storage.yandexcloud.net
	Tokens   TokenSource
	Client   *http.Client
}

func (s *Storage) objectURL(bucket, key string) string {
	parts := strings.Split(key, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return strings.TrimRight(s.Endpoint, "/") + "/" + url.PathEscape(bucket) + "/" + strings.Join(parts, "/")
}

// Get downloads an object, refusing anything larger than maxBytes.
func (s *Storage) Get(ctx context.Context, bucket, key string, maxBytes int64) ([]byte, error) {
	resp, err := s.do(ctx, http.MethodGet, bucket, key, nil, "")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, &HTTPError{Op: "get object", Status: resp.StatusCode}
	}
	if resp.ContentLength > maxBytes {
		return nil, ErrTooLarge
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, ErrTooLarge
	}
	return data, nil
}

// Put uploads an object.
func (s *Storage) Put(ctx context.Context, bucket, key, contentType string, data []byte) error {
	resp, err := s.do(ctx, http.MethodPut, bucket, key, data, contentType)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return &HTTPError{Op: "put object", Status: resp.StatusCode}
	}
	return nil
}

func (s *Storage) do(ctx context.Context, method, bucket, key string, body []byte, contentType string) (*http.Response, error) {
	token, err := s.Tokens.Token(ctx)
	if err != nil {
		return nil, err
	}
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, s.objectURL(bucket, key), reader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-YaCloud-SubjectToken", token)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := s.Client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("object storage: %w", err)
	}
	return resp, nil
}

// HTTPError is a non-success answer from a Yandex Cloud API.
type HTTPError struct {
	Op     string
	Status int
	Body   string
}

func (e *HTTPError) Error() string {
	if e.Body != "" {
		return fmt.Sprintf("%s: HTTP %d: %s", e.Op, e.Status, e.Body)
	}
	return fmt.Sprintf("%s: HTTP %d", e.Op, e.Status)
}

// Temporary reports whether retrying may help (throttling, server errors).
func (e *HTTPError) Temporary() bool {
	return e.Status == http.StatusTooManyRequests || e.Status >= 500
}
