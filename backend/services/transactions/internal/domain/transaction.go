// Package domain holds the Transaction aggregate and the rules of the
// anti-fraud flow. It knows nothing about HTTP, SQL or other services.
package domain

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// ID identifies a transaction or an account (both are UUIDs).
type ID string

// NewID returns a random UUID v4.
func NewID() ID { return ID(uuid.NewString()) }

// ParseID accepts a UUID; field names the input in the error.
func ParseID(s, field string) (ID, error) {
	u, err := uuid.Parse(strings.TrimSpace(s))
	if err != nil {
		return "", invalid(field, "must be a UUID")
	}
	return ID(u.String()), nil
}

// Transaction is the aggregate root.
type Transaction struct {
	id             ID
	accountID      ID
	kind           Kind
	amount         Money
	merchantName   string
	counterpartyID ID // transfers only
	description    string
	status         Status
	declineReason  string
	decidedBy      string
	riskScore      int // -1 until scored
	reviewReason   string
	idempotencyKey string
	createdAt      time.Time
	updatedAt      time.Time
}

// NewParams are the inputs for a new transaction.
type NewParams struct {
	ID             ID
	AccountID      ID
	Kind           Kind
	Amount         Money
	MerchantName   string
	CounterpartyID ID
	Description    string
	IdempotencyKey string
	Now            time.Time
}

// New creates a pending transaction after checking that the fields fit
// the kind: a purchase names a merchant, a transfer names a counterparty.
func New(p NewParams) (*Transaction, error) {
	if !p.Amount.IsPositive() {
		return nil, invalid("amount", "must be greater than zero")
	}
	merchant := strings.Join(strings.Fields(p.MerchantName), " ")
	switch p.Kind {
	case KindPurchase:
		if n := utf8.RuneCountInString(merchant); n < 2 || n > 200 {
			return nil, invalid("merchant_name", "purchase needs a merchant name of 2 to 200 characters")
		}
		if p.CounterpartyID != "" {
			return nil, invalid("counterparty_account_id", "only transfers have a counterparty")
		}
	case KindTransfer:
		if p.CounterpartyID == "" {
			return nil, invalid("counterparty_account_id", "transfer needs a counterparty account")
		}
		if p.CounterpartyID == p.AccountID {
			return nil, invalid("counterparty_account_id", "cannot transfer to the same account")
		}
		if merchant != "" {
			return nil, invalid("merchant_name", "only purchases have a merchant")
		}
	case KindWithdrawal:
		if merchant != "" || p.CounterpartyID != "" {
			return nil, invalid("kind", "withdrawal has no merchant or counterparty")
		}
	default:
		return nil, invalid("kind", "unknown kind")
	}
	description := strings.TrimSpace(p.Description)
	if utf8.RuneCountInString(description) > 500 {
		return nil, invalid("description", "must be at most 500 characters")
	}
	if len(p.IdempotencyKey) > 100 {
		return nil, invalid("idempotency_key", "must be at most 100 characters")
	}

	now := normaliseTime(p.Now)
	return &Transaction{
		id:             p.ID,
		accountID:      p.AccountID,
		kind:           p.Kind,
		amount:         p.Amount,
		merchantName:   merchant,
		counterpartyID: p.CounterpartyID,
		description:    description,
		status:         StatusPending,
		riskScore:      -1,
		idempotencyKey: p.IdempotencyKey,
		createdAt:      now,
		updatedAt:      now,
	}, nil
}

// Approve accepts the transaction. by is the user id or SystemActor.
func (t *Transaction) Approve(by string, now time.Time) error {
	if t.status.IsFinal() {
		return ErrAlreadyDecided
	}
	t.status = StatusApproved
	t.decidedBy = by
	t.touch(now)
	return nil
}

// Decline rejects the transaction with a reason for the audit trail.
func (t *Transaction) Decline(reason, by string, now time.Time) error {
	if t.status.IsFinal() {
		return ErrAlreadyDecided
	}
	reason = strings.TrimSpace(reason)
	if n := utf8.RuneCountInString(reason); n < 3 || n > 500 {
		return invalid("reason", "must be 3 to 500 characters")
	}
	t.status = StatusDeclined
	t.declineReason = reason
	t.decidedBy = by
	t.touch(now)
	return nil
}

// ApplyRisk records scoring's verdict on a pending transaction.
func (t *Transaction) ApplyRisk(r RiskAssessment, now time.Time) error {
	if t.status != StatusPending {
		return ErrAlreadyDecided
	}
	if r.Score < 0 || r.Score > 100 {
		return invalid("risk_score", "must be 0 to 100")
	}
	t.riskScore = r.Score
	switch r.Decision {
	case RiskApprove:
		t.status = StatusApproved
		t.decidedBy = ScoringActor
	case RiskReview:
		t.status = StatusReview
		t.reviewReason = ReviewRiskScore
	case RiskDecline:
		t.status = StatusDeclined
		t.declineReason = ReasonRiskTooHigh
		t.decidedBy = ScoringActor
	default:
		return invalid("decision", "unknown risk decision")
	}
	t.touch(now)
	return nil
}

// SendToReview hands a pending transaction to an analyst, e.g. when scoring
// could not be reached: fail safe, never approve unchecked money.
func (t *Transaction) SendToReview(reason string, now time.Time) error {
	if t.status != StatusPending {
		return ErrAlreadyDecided
	}
	t.status = StatusReview
	t.reviewReason = reason
	t.touch(now)
	return nil
}

// SameRequest reports whether a repeated request with the same idempotency
// key asks for the same operation. A different body under a reused key is
// a client bug and must not silently return the old transaction.
func (t *Transaction) SameRequest(p NewParams) bool {
	return t.accountID == p.AccountID && t.kind == p.Kind && t.amount == p.Amount &&
		t.counterpartyID == p.CounterpartyID &&
		t.merchantName == strings.Join(strings.Fields(p.MerchantName), " ")
}

func (t *Transaction) touch(now time.Time) { t.updatedAt = normaliseTime(now) }

// normaliseTime keeps UTC microseconds, the precision PostgreSQL stores.
func normaliseTime(t time.Time) time.Time { return t.UTC().Truncate(time.Microsecond) }

// Getters.

func (t *Transaction) ID() ID                { return t.id }
func (t *Transaction) AccountID() ID         { return t.accountID }
func (t *Transaction) Kind() Kind            { return t.kind }
func (t *Transaction) Amount() Money         { return t.amount }
func (t *Transaction) MerchantName() string  { return t.merchantName }
func (t *Transaction) CounterpartyID() ID    { return t.counterpartyID }
func (t *Transaction) Description() string   { return t.description }
func (t *Transaction) Status() Status        { return t.status }
func (t *Transaction) DeclineReason() string { return t.declineReason }
func (t *Transaction) DecidedBy() string     { return t.decidedBy }
func (t *Transaction) ReviewReason() string  { return t.reviewReason }

// RiskScore returns the score and whether the transaction was scored.
func (t *Transaction) RiskScore() (int, bool) { return t.riskScore, t.riskScore >= 0 }
func (t *Transaction) IdempotencyKey() string { return t.idempotencyKey }
func (t *Transaction) CreatedAt() time.Time   { return t.createdAt }
func (t *Transaction) UpdatedAt() time.Time   { return t.updatedAt }

// RestoreParams carries stored values back into a Transaction.
type RestoreParams struct {
	ID             ID
	AccountID      ID
	Kind           Kind
	Amount         Money
	MerchantName   string
	CounterpartyID ID
	Description    string
	Status         Status
	DeclineReason  string
	DecidedBy      string
	RiskScore      *int
	ReviewReason   string
	IdempotencyKey string
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// Restore rebuilds a transaction loaded from storage without validation.
func Restore(p RestoreParams) *Transaction {
	risk := -1
	if p.RiskScore != nil {
		risk = *p.RiskScore
	}
	return &Transaction{
		riskScore: risk, reviewReason: p.ReviewReason,
		id: p.ID, accountID: p.AccountID, kind: p.Kind, amount: p.Amount,
		merchantName: p.MerchantName, counterpartyID: p.CounterpartyID,
		description: p.Description, status: p.Status, declineReason: p.DeclineReason,
		decidedBy: p.DecidedBy, idempotencyKey: p.IdempotencyKey,
		createdAt: p.CreatedAt.UTC(), updatedAt: p.UpdatedAt.UTC(),
	}
}
