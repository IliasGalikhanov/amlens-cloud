// Command accounts runs accounts-service: clients, accounts and sign-in.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/config"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/logger"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/infra/security"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/monitoring"
	accountshttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/transport/http"
)

const serviceName = "accounts-service"

type settings struct {
	config.Base
	DatabaseURL    string
	DBMaxConns     int
	MigrateOnStart bool
	StartupTimeout time.Duration

	JWTSecret  string
	JWTIssuer  string
	JWTTTL     time.Duration
	BcryptCost int

	// Optional first administrator, created once if the email is free.
	BootstrapAdminEmail    string
	BootstrapAdminPassword string

	// Monitoring screen; without PROMETHEUS_URL it says "not connected".
	Monitoring monitoring.Config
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

		JWTSecret:  r.Required("JWT_SECRET"),
		JWTIssuer:  r.String("JWT_ISSUER", "antifraud"),
		JWTTTL:     r.Duration("JWT_TTL", time.Hour),
		BcryptCost: r.Int("BCRYPT_COST", 12),

		BootstrapAdminEmail:    r.String("BOOTSTRAP_ADMIN_EMAIL", ""),
		BootstrapAdminPassword: r.String("BOOTSTRAP_ADMIN_PASSWORD", ""),

		Monitoring: monitoring.Config{
			PrometheusURL: r.String("PROMETHEUS_URL", ""),
			Namespace:     r.String("K8S_NAMESPACE", "antifraud"),
			TerraformFile: r.String("TERRAFORM_STATUS_FILE", ""),
			GrafanaURL:    r.String("GRAFANA_URL", ""),
		},
	}
	if (s.BootstrapAdminEmail == "") != (s.BootstrapAdminPassword == "") {
		return s, fmt.Errorf("invalid configuration: set both BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD or neither")
	}
	return s, r.Err()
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

	// SIGTERM comes from Kubernetes on pod deletion and rolling updates.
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

	authSvc, err := app.NewAuthService(postgres.NewUsers(pool),
		security.NewBcrypt(cfg.BcryptCost), security.TokenIssuer{Tokens: tokens})
	if err != nil {
		return err
	}
	if cfg.BootstrapAdminEmail != "" {
		created, err := authSvc.EnsureAdmin(startCtx, cfg.BootstrapAdminEmail, cfg.BootstrapAdminPassword)
		if err != nil {
			log.Error("bootstrap admin failed", slog.Any("error", err))
			return err
		}
		if created {
			log.Info("bootstrap admin created", slog.String("email", cfg.BootstrapAdminEmail))
		}
	}

	router := accountshttp.NewRouter(accountshttp.Deps{
		Log:        log,
		Probes:     probes,
		Accounts:   app.NewService(postgres.NewRepository(pool)),
		Auth:       authSvc,
		Tokens:     tokens,
		Metrics:    m,
		Monitoring: monitoring.NewService(cfg.Monitoring, log),
	})

	err = httpserver.Run(ctx, httpserver.Config{
		Addr:            cfg.HTTPAddr,
		ShutdownTimeout: cfg.ShutdownTimeout,
	}, router, log)
	if err != nil {
		log.Error("server failed", slog.Any("error", err))
	}
	return err
}
