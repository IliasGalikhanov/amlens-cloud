package app

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
)

// EvaluateInput describes the transaction to score.
type EvaluateInput struct {
	TransactionID         string
	AccountID             string
	Kind                  string
	Amount                string
	Currency              string
	MerchantName          string
	CounterpartyAccountID string
	OccurredAt            time.Time
}

// Evaluate scores a transaction. Calling it again for the same transaction
// returns the stored result, so a retried call cannot change the decision.
func (s *Service) Evaluate(ctx context.Context, in EvaluateInput) (domain.Evaluation, error) {
	f, err := s.facts(in)
	if err != nil {
		return domain.Evaluation{}, err
	}
	if ev, err := s.evals.Get(ctx, f.TransactionID); err == nil {
		return ev, nil
	} else if !errors.Is(err, domain.ErrEvaluationNotFound) {
		return domain.Evaluation{}, err
	}

	rules, err := s.rules.List(ctx)
	if err != nil {
		return domain.Evaluation{}, err
	}
	f.RecentCounts = map[time.Duration]int{}
	for _, w := range domain.VelocityWindows(rules) {
		n, err := s.evals.CountRecent(ctx, f.AccountID, f.OccurredAt.Add(-w), f.OccurredAt, f.TransactionID)
		if err != nil {
			return domain.Evaluation{}, err
		}
		f.RecentCounts[w] = n
	}

	ev := domain.Evaluate(rules, f, s.policy, s.now())
	return s.evals.Save(ctx, ev)
}

// GetEvaluation explains an earlier decision.
func (s *Service) GetEvaluation(ctx context.Context, transactionID string) (domain.Evaluation, error) {
	id, err := uuid.Parse(transactionID)
	if err != nil {
		return domain.Evaluation{}, domain.ErrEvaluationNotFound
	}
	return s.evals.Get(ctx, id.String())
}

func (s *Service) facts(in EvaluateInput) (domain.Facts, error) {
	txID, err := uuid.Parse(in.TransactionID)
	if err != nil {
		return domain.Facts{}, domain.Invalid("transaction_id", "must be a UUID")
	}
	accID, err := uuid.Parse(in.AccountID)
	if err != nil {
		return domain.Facts{}, domain.Invalid("account_id", "must be a UUID")
	}
	currency, err := domain.ParseCurrency(in.Currency)
	if err != nil {
		return domain.Facts{}, err
	}
	amount, err := domain.ParseMoney(in.Amount, currency)
	if err != nil {
		return domain.Facts{}, err
	}
	if in.OccurredAt.IsZero() {
		return domain.Facts{}, domain.Invalid("occurred_at", "is required")
	}
	return domain.Facts{
		TransactionID:  txID.String(),
		AccountID:      accID.String(),
		Kind:           in.Kind,
		Amount:         amount,
		MerchantName:   strings.TrimSpace(in.MerchantName),
		CounterpartyID: in.CounterpartyAccountID,
		OccurredAt:     in.OccurredAt.UTC(),
		LocalHour:      in.OccurredAt.In(s.bankZone).Hour(),
	}, nil
}
