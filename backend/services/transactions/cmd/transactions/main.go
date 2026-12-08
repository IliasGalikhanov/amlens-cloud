// Command transactions runs transactions-service: payments, transfers and
// withdrawals with their anti-fraud decision.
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
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/objectstore"
	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/accounts"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/infra/scoring"
	txhttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/transport/http"
)

const serviceName = "transactions-service"

type settings struct {
	config.Base
	DatabaseURL    string
	DBMaxConns     int
	MigrateOnStart bool
	StartupTimeout time.Duration

	JWTSecret string
	JWTIssuer string
	JWTTTL    time.Duration

	AccountsURL     string
	AccountsTimeout time.Duration
	ScoringURL      string
	ScoringTimeout  time.Duration
	BankTimeZone    *time.Location

	Storage            objectstore.Config
	ReceiptUploadTTL   time.Duration
	ReceiptDownloadTTL time.Duration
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

		AccountsURL:     r.Required("ACCOUNTS_URL"),
		AccountsTimeout: r.Duration("ACCOUNTS_TIMEOUT", 2*time.Second),
		ScoringURL:      r.Required("SCORING_URL"),
		ScoringTimeout:  r.Duration("SCORING_TIMEOUT", 2*time.Second),

		Storage: objectstore.Config{
			Endpoint:        objectstore.Endpoint(r.String("S3_ENDPOINT", "storage.yandexcloud.net")),
			Region:          r.String("S3_REGION", "ru-central1"),
			AccessKeyID:     r.Required("S3_ACCESS_KEY_ID"),
			SecretAccessKey: r.Required("S3_SECRET_ACCESS_KEY"),
			UseSSL:          r.String("S3_USE_SSL", "true") == "true",
			Bucket:          r.String("RECEIPTS_BUCKET", "raw-uploads"),
			PublicEndpoint:  objectstore.Endpoint(r.String("S3_PUBLIC_ENDPOINT", "")),
		},
		ReceiptUploadTTL:   r.Duration("RECEIPT_UPLOAD_TTL", 15*time.Minute),
		ReceiptDownloadTTL: r.Duration("RECEIPT_DOWNLOAD_TTL", 5*time.Minute),
	}
	zone := r.String("BANK_TIME_ZONE", "Asia/Almaty")
	if s.BankTimeZone, err = time.LoadLocation(zone); err != nil {
		return s, fmt.Errorf("invalid configuration: BANK_TIME_ZONE %q: %w", zone, err)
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

	// Readiness checks only our own database. If accounts-service is down,
	// creating transactions answers 503, but reads keep working; marking
	// every transactions pod unready would turn one outage into two.
	probes := health.NewRegistry(2 * time.Second)
	probes.Add("postgres", pool.Ping)

	m := metrics.New(cfg.ServiceName)
	m.WatchPool(pool)

	serviceToken := auth.NewServiceToken(tokens, cfg.ServiceName)
	observe := func(target string) svcclient.Option {
		return svcclient.WithObserver(func(status int, err error, d time.Duration) { m.ObserveOutbound(target, status, err, d) })
	}
	accountsClient := accounts.New(svcclient.New(cfg.AccountsURL, serviceToken, cfg.AccountsTimeout, observe("accounts-service")))
	scoringClient := scoring.New(svcclient.New(cfg.ScoringURL, serviceToken, cfg.ScoringTimeout, observe("scoring-service")))

	store, err := objectstore.New(cfg.Storage)
	if err != nil {
		return err
	}
	// Signing links needs no network, so a storage problem must not stop
	// the service; report it once so a wrong key or bucket is noticed.
	if err := store.Ping(startCtx); err != nil {
		log.Warn("object storage check failed", slog.String("bucket", cfg.Storage.Bucket), slog.Any("error", err))
	}

	txRepo := postgres.NewRepository(pool)
	router := txhttp.NewRouter(txhttp.Deps{
		Log:          log,
		Probes:       probes,
		Transactions: app.NewService(txRepo, accountsClient, scoringClient, cfg.BankTimeZone),
		Receipts: app.NewReceiptService(txRepo, postgres.NewReceipts(pool), store, app.ReceiptConfig{
			UploadTTL: cfg.ReceiptUploadTTL, DownloadTTL: cfg.ReceiptDownloadTTL,
		}),
		Stats:   app.NewStatsService(txRepo, cfg.BankTimeZone),
		Tokens:  tokens,
		Metrics: m,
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
