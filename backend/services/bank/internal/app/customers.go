package app

import (
	"context"
	"errors"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

// RegisterInput is the raw request of a new customer.
type RegisterInput struct {
	Phone    string
	FullName string
	PIN      string
}

// Register opens an account in the anti-fraud system and stores the
// customer with the starting balance.
func (s *Service) Register(ctx context.Context, in RegisterInput) (*domain.Customer, error) {
	phone, err := domain.ParsePhone(in.Phone)
	if err != nil {
		return nil, err
	}
	name, err := domain.ParseFullName(in.FullName)
	if err != nil {
		return nil, err
	}
	if err := domain.ValidatePIN(in.PIN); err != nil {
		return nil, err
	}
	// Checked first so a taken phone does not leave an unused account in the
	// anti-fraud system; the unique constraint still decides a race.
	if _, err := s.repo.GetCustomerByPhone(ctx, phone); err == nil {
		return nil, domain.ErrPhoneTaken
	} else if !errors.Is(err, domain.ErrCustomerNotFound) {
		return nil, err
	}
	hash, err := s.hasher.Hash(in.PIN)
	if err != nil {
		return nil, err
	}
	accountID, number, err := s.antifraud.OpenAccount(ctx, name, domain.DemoIIN(s.random()))
	if err != nil {
		return nil, err
	}
	c := &domain.Customer{
		ID: domain.NewID(), Phone: phone, FullName: name, PINHash: hash,
		AccountID: accountID, AccountNumber: number,
		Balance: s.startBalance, CreatedAt: s.now().UTC().Truncate(time.Microsecond),
	}
	if err := s.repo.CreateCustomer(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

// Login checks the phone and PIN. An unknown phone and a wrong PIN give the
// same error and take about the same time.
func (s *Service) Login(ctx context.Context, phone, pin string) (*domain.Customer, error) {
	p, err := domain.ParsePhone(phone)
	if err != nil {
		return nil, domain.ErrInvalidCredentials
	}
	c, err := s.repo.GetCustomerByPhone(ctx, p)
	if errors.Is(err, domain.ErrCustomerNotFound) {
		s.hasher.Matches(s.dummyHash, pin)
		return nil, domain.ErrInvalidCredentials
	}
	if err != nil {
		return nil, err
	}
	err = s.repo.UpdateLogin(ctx, c.ID, func(c *domain.Customer) error { return c.BeginLogin(s.now()) })
	if err != nil {
		return nil, err
	}
	if !s.hasher.Matches(c.PINHash, pin) {
		return nil, domain.ErrInvalidCredentials
	}
	err = s.repo.UpdateLogin(ctx, c.ID, func(c *domain.Customer) error { c.LoginSucceeded(); return nil })
	if err != nil {
		return nil, err
	}
	return c, nil
}

// Customer returns the signed-in customer.
func (s *Service) Customer(ctx context.Context, id string) (*domain.Customer, error) {
	cid, err := domain.ParseID(id)
	if err != nil {
		return nil, domain.ErrCustomerNotFound
	}
	return s.repo.GetCustomer(ctx, cid)
}

// FindRecipient looks a customer up by phone, to show the name before a transfer.
func (s *Service) FindRecipient(ctx context.Context, phone string) (*domain.Customer, error) {
	p, err := domain.ParsePhone(phone)
	if err != nil {
		return nil, err
	}
	c, err := s.repo.GetCustomerByPhone(ctx, p)
	if errors.Is(err, domain.ErrCustomerNotFound) {
		return nil, domain.ErrRecipientNotFound
	}
	return c, err
}
