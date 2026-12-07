package auth

import (
	"sync"
	"time"
)

// ServiceToken gives a service its own token for calling other services.
// The token is signed with the shared secret, cached and renewed a minute
// before it expires, so calls do not sign a new JWT every time.
type ServiceToken struct {
	tokens  *Tokens
	subject string

	mu        sync.Mutex
	token     string
	expiresAt time.Time
}

// NewServiceToken creates a token source for the named service.
func NewServiceToken(tokens *Tokens, serviceName string) *ServiceToken {
	return &ServiceToken{tokens: tokens, subject: serviceName}
}

// Token returns a valid service token.
func (s *ServiceToken) Token() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.token != "" && s.tokens.now().Before(s.expiresAt.Add(-time.Minute)) {
		return s.token, nil
	}
	token, exp, err := s.tokens.Issue(s.subject, RoleService)
	if err != nil {
		return "", err
	}
	s.token, s.expiresAt = token, exp
	return token, nil
}
