package app

import (
	"context"
	"log/slog"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

const (
	// A processing payment younger than this may still be in Transfer.
	stuckAfter  = submitTimeout + 5*time.Second
	settleBatch = 50
)

// SettlePending asks the anti-fraud system about payments an analyst is
// reviewing and repeats those that got no answer. It returns how many
// reached a final status.
func (s *Service) SettlePending(ctx context.Context) (int, error) {
	now := s.now()
	pending, err := s.repo.TakeUnsettled(ctx, now.Add(-stuckAfter), now, settleBatch)
	if err != nil {
		return 0, err
	}
	settled := 0
	for _, p := range pending {
		updated, err := s.recheck(ctx, p)
		if err != nil {
			s.log.WarnContext(ctx, "payment not settled yet",
				slog.String("payment_id", string(p.ID)), slog.Any("error", err))
			continue
		}
		if updated.Status.IsFinal() {
			settled++
			s.log.InfoContext(ctx, "payment settled",
				slog.String("payment_id", string(p.ID)), slog.String("status", string(updated.Status)))
		}
	}
	return settled, nil
}

func (s *Service) recheck(ctx context.Context, p *domain.Payment) (*domain.Payment, error) {
	if p.Status == domain.StatusProcessing {
		return s.submit(ctx, p)
	}
	v, err := s.antifraud.Check(ctx, p.AntifraudID)
	if err != nil {
		return nil, err
	}
	if v.Status == domain.StatusReview {
		return p, nil
	}
	return s.repo.ApplyVerdict(ctx, p.ID, v, s.now())
}

// RunSettler calls SettlePending every interval until ctx ends. Polling
// needs no change in the anti-fraud system and no way in from the cloud to
// the laptop where the bank runs.
func (s *Service) RunSettler(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if _, err := s.SettlePending(ctx); err != nil && ctx.Err() == nil {
				s.log.ErrorContext(ctx, "settling payments failed", slog.Any("error", err))
			}
		}
	}
}
