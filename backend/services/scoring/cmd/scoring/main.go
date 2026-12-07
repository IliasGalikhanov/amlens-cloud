// Command scoring runs scoring-service: fraud rules and the risk score of
// each transaction.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata" // bank time zone works even in a minimal container image

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/config"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/logger"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/infra/postgres"
	scoringhttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/transport/http"
)

const serviceName = "scoring-service"

type settings struct {
	config.Base
	DatabaseURL    string
	DBMaxConns     int
	MigrateOnStart bool
	StartupTimeout time.Duration

	JWTSecret string
	JWTIssuer string
	JWTTTL    time.Duration

	Policy       domain.Policy
	BankTimeZone *time.Location
}

func loadSettings() (settings, error) {
	base, err := config.LoadBase(serviceName)
	if err != nil {
		return settings{}, err
	}
	r := config.NewReader()
	s := settings{
		Base:           base,
		DatabaseURL:    r.Required("DATABASE_URL"),
		DBMaxConns:     r.Int("DB_MAX_CONNS", 10),
		MigrateOnStart: r.String("MIGRATE_ON_START", "true") == "true",
		StartupTimeout: r.Duration("STARTUP_TIMEOUT", 60*time.Second),

		JWTSecret: r.Required("JWT_SECRET"),
		JWTIssuer: r.String("JWT_ISSUER", "antifraud"),
		JWTTTL:    r.Duration("JWT_TTL", time.Hour),
	}
	reviewAt, declineAt := r.Int("REVIEW_THRESHOLD", 40), r.Int("DECLINE_THRESHOLD", 80)
	if err := r.Err(); err != nil {
		return s, err
	}
	if s.Policy, err = domain.NewPolicy(reviewAt, declineAt); err != nil {
		return s, fmt.Errorf("invalid configuration: %w", err)
	}
	zone := r.String("BANK_TIME_ZONE", "Asia/Almaty")
	if s.BankTimeZone, err = time.LoadLocation(zone); err != nil {
		return s, fmt.Errorf("invalid configuration: BANK_TIME_ZONE %q: %w", zone, err)
	}
	return s, nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := loadSettings()
	if err != nil {
		return err
	}
	log := logger.New(cfg.ServiceName, cfg.LogLevel)

	tokens, err := auth.NewTokens(cfg.JWTSecret, cfg.JWTIssuer, cfg.JWTTTL)
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	startCtx, cancel := context.WithTimeout(ctx, cfg.StartupTimeout)
	defer cancel()
	pool, err := pg.Open(startCtx, pg.Config{URL: cfg.DatabaseURL, MaxConns: int32(cfg.DBMaxConns)})
	if err != nil {
		log.Error("database unavailable", slog.Any("error", err))
		return err
	}
	defer pool.Close()

	if cfg.MigrateOnStart {
		if err := pg.Migrate(startCtx, pool, postgres.Schema, postgres.Migrations()); err != nil {
			log.Error("migration failed", slog.Any("error", err))
			return err
		}
		log.Info("migrations applied")
	}

	probes := health.NewRegistry(2 * time.Second)
	probes.Add("postgres", pool.Ping)

	m := metrics.New(cfg.ServiceName)
	m.WatchPool(pool)

	svc := app.NewService(postgres.NewRules(pool), postgres.NewEvaluations(pool), cfg.Policy, cfg.BankTimeZone)
	router := scoringhttp.NewRouter(scoringhttp.Deps{Log: log, Probes: probes, Scoring: svc, Tokens: tokens, Metrics: m})

	log.Info("scoring policy", slog.Int("review_at", cfg.Policy.ReviewAt), slog.Int("decline_at", cfg.Policy.DeclineAt))
	err = httpserver.Run(ctx, httpserver.Config{
		Addr:            cfg.HTTPAddr,
		ShutdownTimeout: cfg.ShutdownTimeout,
	}, router, log)
	if err != nil {
		log.Error("server failed", slog.Any("error", err))
	}
	return err
}
