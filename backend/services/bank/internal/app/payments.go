package app

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

// submitTimeout bounds one payment's conversation with the anti-fraud
// system. It is below the HTTP server's write timeout.
const submitTimeout = 20 * time.Second

// Transfer sends money to another customer by phone.
func (s *Service) Transfer(ctx context.Context, payerID, phone, amount, description, key string) (*domain.Payment, error) {
	to, err := s.FindRecipient(ctx, phone)
	if err != nil {
		return nil, err
	}
	return s.pay(ctx, payerID, amount, domain.Payment{
		Kind: domain.KindTransfer, To: domain.PartyOf(to), Description: description, IdempotencyKey: key,
	})
}

// Purchase pays a merchant.
func (s *Service) Purchase(ctx context.Context, payerID, merchant, amount, key string) (*domain.Payment, error) {
	return s.pay(ctx, payerID, amount, domain.Payment{
		Kind: domain.KindPurchase, MerchantName: merchant, IdempotencyKey: key,
	})
}

// pay holds the money, asks the anti-fraud system and settles.
//
// The hold is committed before the call: if the network, the cloud or this
// process fails half-way, the money stays reserved and SettlePending
// finishes the payment later. The customer then sees "processing".
func (s *Service) pay(ctx context.Context, payerID, amount string, p domain.Payment) (*domain.Payment, error) {
	payer, err := s.Customer(ctx, payerID)
	if err != nil {
		return nil, err
	}
	if p.Amount, err = domain.ParseMoney(amount); err != nil {
		return nil, err
	}
	p.ID, p.From = domain.NewID(), domain.PartyOf(payer)
	payment, err := domain.NewPayment(p, s.now())
	if err != nil {
		return nil, err
	}
	stored, replayed, err := s.repo.StartPayment(ctx, payment)
	if err != nil || replayed {
		return stored, err
	}

	// A phone that loses Wi-Fi must not interrupt a started payment.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), submitTimeout)
	defer cancel()
	settled, err := s.submit(ctx, stored)
	if err != nil {
		s.log.WarnContext(ctx, "payment left processing",
			slog.String("payment_id", string(stored.ID)), slog.Any("error", err))
		return stored, nil
	}
	return settled, nil
}

func (s *Service) submit(ctx context.Context, p *domain.Payment) (*domain.Payment, error) {
	v, err := s.antifraud.Submit(ctx, p)
	if errors.Is(err, domain.ErrAntifraudRefused) {
		s.log.ErrorContext(ctx, "anti-fraud refused the payment",
			slog.String("payment_id", string(p.ID)), slog.Any("error", err))
		v, err = domain.Verdict{Status: domain.StatusRejected, RejectCode: domain.RejectNotAccepted}, nil
	}
	if err != nil {
		return nil, err
	}
	return s.repo.ApplyVerdict(ctx, p.ID, v, s.now())
}

// Payments lists the customer's history.
func (s *Service) Payments(ctx context.Context, customerID string, limit, offset int) ([]*domain.Payment, error) {
	id, err := domain.ParseID(customerID)
	if err != nil {
		return nil, domain.ErrCustomerNotFound
	}
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		return nil, domain.Invalid("offset", "must not be negative")
	}
	return s.repo.ListPayments(ctx, id, min(limit, 200), offset)
}

// Payment returns one payment of the customer. Another customer's payment,
// or an incoming one that has not completed, looks like a missing one.
func (s *Service) Payment(ctx context.Context, customerID, id string) (*domain.Payment, error) {
	pid, err := domain.ParseID(id)
	if err != nil {
		return nil, domain.ErrPaymentNotFound
	}
	p, err := s.repo.GetPayment(ctx, pid)
	if err != nil {
		return nil, err
	}
	incoming := string(p.To.CustomerID) == customerID && p.Status == domain.StatusCompleted
	if string(p.From.CustomerID) != customerID && !incoming {
		return nil, domain.ErrPaymentNotFound
	}
	return p, nil
}
