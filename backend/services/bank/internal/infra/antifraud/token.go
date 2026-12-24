package antifraud

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Login signs in to the anti-fraud system as its administrator and keeps the
// access token until a minute before it expires. It implements
// svcclient.TokenSource. The bank uses an ordinary user, not the services'
// JWT secret, so that secret never leaves the cloud.
type Login struct {
	url, email, password string
	http                 *http.Client

	mu        sync.Mutex
	token     string
	expiresAt time.Time
}

// NewLogin creates a token source; nothing is sent until the first Token.
func NewLogin(baseURL, email, password string, timeout time.Duration) *Login {
	return &Login{
		url:   strings.TrimRight(baseURL, "/") + "/api/v1/auth/login",
		email: email, password: password,
		http: &http.Client{
			Timeout: timeout,
			// Never replay the password to wherever a redirect points.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

// Token returns a valid access token, signing in when needed.
func (l *Login) Token() (string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.token != "" && time.Now().Before(l.expiresAt.Add(-time.Minute)) {
		return l.token, nil
	}
	body, err := json.Marshal(map[string]string{"email": l.email, "password": l.password})
	if err != nil {
		return "", err
	}
	resp, err := l.http.Post(l.url, "application/json", bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("anti-fraud sign-in: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("anti-fraud sign-in: status %d", resp.StatusCode)
	}
	var out struct {
		AccessToken string `json:"access_token"`
		// Relative, so a wrong clock on the laptop does not matter.
		ExpiresIn int `json:"expires_in"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil || out.AccessToken == "" {
		return "", fmt.Errorf("anti-fraud sign-in: unexpected answer")
	}
	l.token, l.expiresAt = out.AccessToken, time.Now().Add(time.Duration(out.ExpiresIn)*time.Second)
	return l.token, nil
}
