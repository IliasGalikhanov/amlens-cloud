package domain

import "context"

// Repository stores accounts. The domain defines what it needs; the
// PostgreSQL adapter in infra implements it.
type Repository interface {
	// Create saves a new account. Returns ErrNumberTaken on a number clash.
	Create(ctx context.Context, a *Account) error
	// Get returns ErrNotFound when the account does not exist.
	Get(ctx context.Context, id ID) (*Account, error)
	// List returns accounts newest first.
	List(ctx context.Context, f ListFilter) ([]*Account, error)
	// Update loads the account, locks it against concurrent changes, applies
	// change and saves the result in one transaction. If change returns an
	// error nothing is saved.
	Update(ctx context.Context, id ID, change func(*Account) error) (*Account, error)
}

// ListFilter narrows List. Zero values mean "no filter".
type ListFilter struct {
	Status    Status
	HolderIIN IIN
	Limit     int
	Offset    int
}
