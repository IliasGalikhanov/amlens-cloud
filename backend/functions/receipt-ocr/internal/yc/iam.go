// Package yc talks to Yandex Cloud from inside a Cloud Function: it gets an
// IAM token for the function's service account and uses it for Object
// Storage and Vision OCR. No static keys are stored in the function.
package yc

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"
)

// MetadataTokenURL is where a function's service account token is served.
const MetadataTokenURL = "http://169.254.169.254/computeMetadata/v1/instance/service-accounts/default/token"

// TokenSource returns an IAM token.
type TokenSource interface {
	Token(ctx context.Context) (string, error)
}

// StaticToken is a fixed token, e.g. from `yc iam create-token` for a local run.
type StaticToken string

func (s StaticToken) Token(context.Context) (string, error) { return string(s), nil }

// MetadataToken fetches the token from the metadata service and caches it
// until shortly before it expires (tokens live about 12 hours).
type MetadataToken struct {
	URL    string
	Client *http.Client

	mu      sync.Mutex
	token   string
	expires time.Time
}

func (m *MetadataToken) Token(ctx context.Context) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.token != "" && time.Now().Before(m.expires.Add(-5*time.Minute)) {
		return m.token, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, m.URL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Metadata-Flavor", "Google")
	resp, err := m.Client.Do(req)
	if err != nil {
		return "", fmt.Errorf("metadata service: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("metadata service returned %d: is a service account attached to the function?", resp.StatusCode)
	}
	var body struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil || body.AccessToken == "" {
		return "", fmt.Errorf("metadata service: bad token response")
	}
	m.token = body.AccessToken
	m.expires = time.Now().Add(time.Duration(body.ExpiresIn) * time.Second)
	return m.token, nil
}
