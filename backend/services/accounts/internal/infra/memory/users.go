package memory

import (
	"context"
	"sync"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/domain"
)

// Users is an in-memory UserRepository for tests.
type Users struct {
	mu    sync.Mutex
	users map[domain.ID]domain.User
}

// NewUsers returns an empty user repository.
func NewUsers() *Users { return &Users{users: map[domain.ID]domain.User{}} }

func (r *Users) Create(_ context.Context, u *domain.User) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, existing := range r.users {
		if existing.Email() == u.Email() {
			return domain.ErrEmailTaken
		}
	}
	r.users[u.ID()] = *u
	return nil
}

func (r *Users) GetByEmail(_ context.Context, email string) (*domain.User, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, u := range r.users {
		if u.Email() == email {
			return &u, nil
		}
	}
	return nil, domain.ErrUserNotFound
}

func (r *Users) GetByID(_ context.Context, id domain.ID) (*domain.User, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	u, ok := r.users[id]
	if !ok {
		return nil, domain.ErrUserNotFound
	}
	return &u, nil
}
