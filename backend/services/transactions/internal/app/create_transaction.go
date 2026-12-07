package app

import (
	"context"
	"errors"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// CreateInput is the raw request for a new transaction.
type CreateInput struct {
	AccountID             string
	Kind                  string
	Amount                string
	Currency              string
	MerchantName          string
	CounterpartyAccountID string
	Description           string
	IdempotencyKey        string
}

// CreateResult tells whether the transaction is new or a repeat of an
// earlier request with the same idempotency key.
type CreateResult struct {
	Transaction *domain.Transaction
	Replayed    bool
}

// ErrIdempotencyConflict: the key was used for a different request.
var ErrIdempotencyConflict = errors.New("idempotency key was used for a different request")

// CreateTransaction registers a transaction.
//
// Requests that cannot describe a valid operation (unknown account, wrong
// currency) are rejected and not stored. Valid operations that the bank
// refuses (blocked account, daily limit) are stored as declined: for
// anti-fraud, refused attempts are as telling as accepted ones.
func (s *Service) CreateTransaction(ctx context.Context, in CreateInput) (CreateResult, error) {
	p, err := s.parse(in)
	if err != nil {
		return CreateResult{}, err
	}

	if p.IdempotencyKey != "" {
		if res, done, err := s.replay(ctx, p); done {
			return res, err
		}
	}

	account, err := s.lookup(ctx, p.AccountID, "account_id")
	if err != nil {
		return CreateResult{}, err
	}
	if account.Currency != p.Amount.Currency() {
		return CreateResult{}, domain.Invalid("currency", "must match the account currency "+string(account.Currency))
	}

	var counterparty domain.AccountInfo
	if p.Kind == domain.KindTransfer {
		counterparty, err = s.lookup(ctx, p.CounterpartyID, "counterparty_account_id")
		if err != nil {
			return CreateResult{}, err
		}
		if counterparty.Currency != account.Currency {
			return CreateResult{}, domain.Invalid("counterparty_account_id", "counterparty account has a different currency")
		}
	}

	t, err := domain.New(p)
	if err != nil {
		return CreateResult{}, err
	}
	now := s.now()
	switch {
	case !account.CanTransact:
		_ = t.Decline(domain.ReasonAccountNotActive, domain.SystemActor, now)
	case p.Kind == domain.KindTransfer && !counterparty.CanTransact:
		_ = t.Decline(domain.ReasonCounterpartyNotActive, domain.SystemActor, now)
	}

	err = s.repo.Add(ctx, t, domain.DayOf(now, s.bankZone), func(t *domain.Transaction, spentMinor int64) {
		if t.Status() == domain.StatusPending && spentMinor+t.Amount().Minor() > account.DailyLimit.Minor() {
			_ = t.Decline(domain.ReasonDailyLimitExceeded, domain.SystemActor, now)
		}
	})
	if errors.Is(err, domain.ErrDuplicateKey) {
		// A parallel request with the same key won the race; answer like a replay.
		if res, done, err := s.replay(ctx, p); done {
			return res, err
		}
	}
	if err != nil {
		return CreateResult{}, err
	}
	return CreateResult{Transaction: t}, nil
}

func (s *Service) parse(in CreateInput) (domain.NewParams, error) {
	accountID, err := domain.ParseID(in.AccountID, "account_id")
	if err != nil {
		return domain.NewParams{}, err
	}
	kind, err := domain.ParseKind(in.Kind)
	if err != nil {
		return domain.NewParams{}, err
	}
	currency, err := domain.ParseCurrency(in.Currency)
	if err != nil {
		return domain.NewParams{}, err
	}
	amount, err := domain.ParseMoney(in.Amount, currency)
	if err != nil {
		return domain.NewParams{}, err
	}
	var counterparty domain.ID
	if in.CounterpartyAccountID != "" {
		if counterparty, err = domain.ParseID(in.CounterpartyAccountID, "counterparty_account_id"); err != nil {
			return domain.NewParams{}, err
		}
	}
	return domain.NewParams{
		ID:             s.newID(),
		AccountID:      accountID,
		Kind:           kind,
		Amount:         amount,
		MerchantName:   in.MerchantName,
		CounterpartyID: counterparty,
		Description:    in.Description,
		IdempotencyKey: in.IdempotencyKey,
		Now:            s.now(),
	}, nil
}

// replay returns the earlier transaction for the same idempotency key.
// done is false when the key has not been used yet.
func (s *Service) replay(ctx context.Context, p domain.NewParams) (res CreateResult, done bool, err error) {
	existing, err := s.repo.GetByIdempotencyKey(ctx, p.AccountID, p.IdempotencyKey)
	if errors.Is(err, domain.ErrNotFound) {
		return CreateResult{}, false, nil
	}
	if err != nil {
		return CreateResult{}, true, err
	}
	if !existing.SameRequest(p) {
		return CreateResult{}, true, ErrIdempotencyConflict
	}
	return CreateResult{Transaction: existing, Replayed: true}, true, nil
}

func (s *Service) lookup(ctx context.Context, id domain.ID, field string) (domain.AccountInfo, error) {
	info, err := s.accounts.GetAccount(ctx, id)
	if errors.Is(err, domain.ErrAccountNotFound) {
		return domain.AccountInfo{}, domain.Invalid(field, "account not found")
	}
	return info, err
}
