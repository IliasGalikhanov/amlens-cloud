package domain

// Kind is what the money is for.
type Kind string

const (
	// KindPurchase pays a merchant; a cash receipt can later confirm it.
	KindPurchase Kind = "purchase"
	// KindTransfer moves money to another account in the system.
	KindTransfer Kind = "transfer"
	// KindWithdrawal takes cash out, e.g. at an ATM.
	KindWithdrawal Kind = "withdrawal"
)

// ParseKind validates a kind from input.
func ParseKind(s string) (Kind, error) {
	switch k := Kind(s); k {
	case KindPurchase, KindTransfer, KindWithdrawal:
		return k, nil
	}
	return "", invalid("kind", "must be purchase, transfer or withdrawal")
}

// Status is where the transaction is in the anti-fraud flow.
//
//	pending  -> approved | review | declined   (scoring decides)
//	review   -> approved | declined            (an analyst decides)
//
// approved and declined are final.
type Status string

const (
	StatusPending  Status = "pending"
	StatusReview   Status = "review"
	StatusApproved Status = "approved"
	StatusDeclined Status = "declined"
)

// ParseStatus validates a status filter.
func ParseStatus(s string) (Status, error) {
	switch st := Status(s); st {
	case StatusPending, StatusReview, StatusApproved, StatusDeclined:
		return st, nil
	}
	return "", invalid("status", "must be pending, review, approved or declined")
}

// IsFinal reports whether no further decision is possible.
func (s Status) IsFinal() bool { return s == StatusApproved || s == StatusDeclined }

// Reasons recorded when the system itself declines a transaction.
const (
	ReasonAccountNotActive      = "account_not_active"
	ReasonCounterpartyNotActive = "counterparty_not_active"
	ReasonDailyLimitExceeded    = "daily_limit_exceeded"
)

// Reasons recorded when scoring decides.
const (
	ReasonRiskTooHigh        = "risk_score_too_high"
	ReviewRiskScore          = "risk_score"
	ReviewScoringUnavailable = "scoring_unavailable"
)

// Actors recorded in decided_by when no person made the decision.
const (
	SystemActor  = "system"
	ScoringActor = "scoring"
)

// RiskDecision is scoring-service's recommendation.
type RiskDecision string

const (
	RiskApprove RiskDecision = "approve"
	RiskReview  RiskDecision = "review"
	RiskDecline RiskDecision = "decline"
)

// RiskAssessment is the result of scoring one transaction.
type RiskAssessment struct {
	Score    int
	Decision RiskDecision
}
