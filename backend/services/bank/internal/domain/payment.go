package domain

import (
	"strings"
	"time"
	"unicode/utf8"
)

// Kind is what the money is for.
type Kind string

const (
	KindTransfer Kind = "transfer"
	KindPurchase Kind = "purchase"
)

// Status of a payment.
//
//	processing -> review | completed | rejected
//	review     -> completed | rejected
//
// processing means the anti-fraud system has not answered yet.
type Status string

const (
	StatusProcessing Status = "processing"
	StatusReview     Status = "review"
	StatusCompleted  Status = "completed"
	StatusRejected   Status = "rejected"
)

// IsFinal reports whether the money has settled.
func (s Status) IsFinal() bool { return s == StatusCompleted || s == StatusRejected }

// Reject codes shown to the customer. They are deliberately vague: naming the
// rule that fired would teach a fraudster how to avoid it.
const (
	RejectAccountBlocked       = "account_blocked"
	RejectRecipientUnavailable = "recipient_unavailable"
	RejectDailyLimit           = "daily_limit"
	RejectSecurity             = "security"
	RejectNotAccepted          = "not_accepted"
)

// Party is one side of a payment as it was when the payment was made.
type Party struct {
	CustomerID ID
	AccountID  string // account in the anti-fraud system
	Name       string // name the other side may see
}

// PartyOf takes the snapshot of a customer.
func PartyOf(c *Customer) Party {
	return Party{CustomerID: c.ID, AccountID: c.AccountID, Name: c.PublicName()}
}

// Payment is a transfer to another customer or a purchase from a merchant.
type Payment struct {
	ID             ID
	Kind           Kind
	From           Party
	To             Party // transfers only
	MerchantName   string
	Amount         Money
	Description    string
	Status         Status
	RejectCode     string
	AntifraudID    string // transaction id there, once known
	IdempotencyKey string
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// NewPayment checks the fields and creates a processing payment.
func NewPayment(p Payment, now time.Time) (*Payment, error) {
	if p.Amount <= 0 {
		return nil, Invalid("amount", "must be greater than zero")
	}
	p.MerchantName = strings.Join(strings.Fields(p.MerchantName), " ")
	p.Description = strings.TrimSpace(p.Description)
	switch p.Kind {
	case KindTransfer:
		if p.To.CustomerID == p.From.CustomerID {
			return nil, Invalid("phone", "cannot transfer to yourself")
		}
	case KindPurchase:
		if n := utf8.RuneCountInString(p.MerchantName); n < 2 || n > 200 {
			return nil, Invalid("merchant_name", "must be 2 to 200 characters")
		}
	default:
		return nil, Invalid("kind", "unknown kind")
	}
	if utf8.RuneCountInString(p.Description) > 200 {
		return nil, Invalid("description", "must be at most 200 characters")
	}
	if n := len(p.IdempotencyKey); n < 8 || n > 100 {
		return nil, Invalid("Idempotency-Key", "header of 8 to 100 characters is required")
	}
	p.Status = StatusProcessing
	p.CreatedAt = now.UTC().Truncate(time.Microsecond)
	p.UpdatedAt = p.CreatedAt
	return &p, nil
}

// SameRequest reports whether other asks for the same operation.
func (p *Payment) SameRequest(other *Payment) bool {
	return p.Kind == other.Kind && p.Amount == other.Amount &&
		p.To.CustomerID == other.To.CustomerID && p.MerchantName == other.MerchantName &&
		p.Description == other.Description
}

// Verdict is the anti-fraud system's answer about one payment.
type Verdict struct {
	AntifraudID string
	Status      Status // review, completed or rejected
	RejectCode  string
}

// Apply records the verdict and moves the money. from is the payer; to is
// the receiver, nil for purchases (that money leaves the bank).
func (p *Payment) Apply(v Verdict, from, to *Customer, now time.Time) error {
	if p.Status.IsFinal() {
		return ErrAlreadySettled
	}
	switch v.Status {
	case StatusReview:
	case StatusCompleted:
		from.Held -= p.Amount
		from.Balance -= p.Amount
		if to != nil {
			to.Balance += p.Amount
		}
	case StatusRejected:
		from.Held -= p.Amount
		p.RejectCode = v.RejectCode
	default:
		return Invalid("status", "unknown verdict")
	}
	if v.AntifraudID != "" {
		p.AntifraudID = v.AntifraudID
	}
	p.Status = v.Status
	p.UpdatedAt = now.UTC().Truncate(time.Microsecond)
	return nil
}
