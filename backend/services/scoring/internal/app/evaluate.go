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
	if err := s.loadHistory(ctx, rules, &f); err != nil {
		return domain.Evaluation{}, err
	}
	ev := domain.Evaluate(rules, f, s.policy, s.now())
	return s.evals.Save(ctx, ev)
}

// loadHistory fills what the enabled rules need to know about the
// account's past: recent counts for velocity rules, the summary for
// the model and the transfer neighbourhood for graph rules. Only history before f.OccurredAt counts.
// Live scoring and the replay of past evaluations share it, so both see
// the same facts.
func (s *Service) loadHistory(ctx context.Context, rules []*domain.Rule, f *domain.Facts) error {
	f.RecentCounts = map[time.Duration]int{}
	for _, w := range domain.VelocityWindows(rules) {
		n, err := s.evals.CountRecent(ctx, f.AccountID, f.OccurredAt.Add(-w), f.OccurredAt, f.TransactionID)
		if err != nil {
			return err
		}
		f.RecentCounts[w] = n
	}

	if domain.NeedsAccountHistory(rules) {
		h, err := s.evals.History(ctx, f.AccountID, f.CounterpartyID, f.OccurredAt, f.TransactionID)
		if err != nil {
			return err
		}
		f.History = &h
	}

	if f.Kind == "transfer" && f.CounterpartyID != "" {
		f.Graphs = map[time.Duration][]domain.Transfer{}
		for _, need := range domain.GraphNeeds(rules) {
			edges, err := s.evals.TransferNeighbourhood(ctx, []string{f.AccountID, f.CounterpartyID},
				need.Hops, f.OccurredAt.Add(-need.Window), f.OccurredAt, s.graphEdgeLimit)
			if err != nil {
				return err
			}
			// History stops before this transfer; the rules need it.
			f.Graphs[need.Window] = append(edges, domain.Transfer{From: f.AccountID, To: f.CounterpartyID, Count: 1})
		}
	}
	return nil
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
	var counterparty string
	if in.CounterpartyAccountID != "" {
		cp, err := uuid.Parse(in.CounterpartyAccountID)
		if err != nil {
			return domain.Facts{}, domain.Invalid("counterparty_account_id", "must be a UUID")
		}
		counterparty = cp.String()
	}
	return domain.Facts{
		TransactionID:  txID.String(),
		AccountID:      accID.String(),
		Kind:           in.Kind,
		Amount:         amount,
		MerchantName:   strings.TrimSpace(in.MerchantName),
		CounterpartyID: counterparty,
		OccurredAt:     in.OccurredAt.UTC(),
		LocalHour:      in.OccurredAt.In(s.bankZone).Hour(),
	}, nil
}
