// Package app holds the use cases of the mini-bank.
package app

import (
	"log/slog"
	"math/rand/v2"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
)

// Service runs the use cases.
type Service struct {
	repo         domain.Repository
	antifraud    domain.Antifraud
	hasher       domain.PINHasher
	log          *slog.Logger
	startBalance domain.Money
	dummyHash    string
	now          func() time.Time
	random       func() uint32
}

// New creates the service. startBalance is the demo money every new
// customer receives.
func New(repo domain.Repository, fraud domain.Antifraud, hasher domain.PINHasher, startBalance domain.Money, log *slog.Logger) (*Service, error) {
	dummy, err := hasher.Hash("0000")
	if err != nil {
		return nil, err
	}
	return &Service{
		repo: repo, antifraud: fraud, hasher: hasher, log: log, startBalance: startBalance,
		dummyHash: dummy, now: time.Now, random: rand.Uint32,
	}, nil
}
