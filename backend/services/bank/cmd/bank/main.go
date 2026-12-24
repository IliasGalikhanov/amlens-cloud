// Command bank runs bank-service: a demo mini-bank whose payments are
// checked by the AMLens anti-fraud system.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/config"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/logger"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/svcclient"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/app"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/domain"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/infra/antifraud"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/infra/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/infra/security"
	bankhttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/bank/internal/transport/http"
)

type settings struct {
	config.Base
	DatabaseURL string
	JWTSecret   string
	JWTTTL      time.Duration
	BcryptCost  int

	AntifraudURL      string
	AntifraudEmail    string
	AntifraudPassword string
	AntifraudTimeout  time.Duration
	SettleInterval    time.Duration

	StartBalance domain.Money
	DailyLimit   domain.Money
}

func loadSettings() (settings, error) {
	base, err := config.LoadBase("bank-service")
	if err != nil {
		return settings{}, err
	}
	r := config.NewReader()
	s := settings{
		Base:        base,
		DatabaseURL: r.Required("DATABASE_URL"),
		JWTSecret:   r.Required("BANK_JWT_SECRET"),
		JWTTTL:      r.Duration("JWT_TTL", 12*time.Hour),
		BcryptCost:  r.Int("BCRYPT_COST", 12),

		AntifraudURL:      r.Required("ANTIFRAUD_URL"),
		AntifraudEmail:    r.Required("ANTIFRAUD_EMAIL"),
		AntifraudPassword: r.Required("ANTIFRAUD_PASSWORD"),
		AntifraudTimeout:  r.Duration("ANTIFRAUD_TIMEOUT", 6*time.Second),
		SettleInterval:    r.Duration("SETTLE_INTERVAL", 3*time.Second),
	}
	if err := r.Err(); err != nil {
		return s, err
	}
	if s.StartBalance, err = domain.ParseMoney(r.String("START_BALANCE", "2000000")); err != nil {
		return s, fmt.Errorf("invalid configuration: START_BALANCE: %w", err)
	}
	if s.DailyLimit, err = domain.ParseMoney(r.String("DAILY_LIMIT", "5000000")); err != nil {
		return s, fmt.Errorf("invalid configuration: DAILY_LIMIT: %w", err)
	}
	return s, checkAntifraudURL(s.AntifraudURL)
}

// checkAntifraudURL refuses to send the administrator's password over plain
// HTTP to anything but this computer or a neighbour container: a name without
// a dot (http://console:8080) is known only inside the Docker network.
func checkAntifraudURL(raw string) error {
	u, err := url.Parse(raw)
	if err == nil && u.Scheme == "https" && u.Host != "" {
		return nil
	}
	if err == nil && u.Scheme == "http" {
		host := u.Hostname()
		ip := net.ParseIP(host)
		if (ip != nil && ip.IsLoopback()) || (ip == nil && host != "" && !strings.Contains(host, ".")) {
			return nil
		}
	}
	return fmt.Errorf("invalid configuration: ANTIFRAUD_URL must be https:// (http:// only for localhost or a container name)")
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

	// Own issuer and secret: a customer's token means nothing to the
	// anti-fraud services, and their tokens mean nothing here.
	tokens, err := auth.NewTokens(cfg.JWTSecret, "minibank", cfg.JWTTTL)
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	startCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	pool, err := pg.Open(startCtx, pg.Config{URL: cfg.DatabaseURL, MaxConns: 10})
	if err != nil {
		log.Error("database unavailable", slog.Any("error", err))
		return err
	}
	defer pool.Close()
	if err := pg.Migrate(startCtx, pool, postgres.Schema, postgres.Migrations()); err != nil {
		log.Error("migration failed", slog.Any("error", err))
		return err
	}

	probes := health.NewRegistry(2 * time.Second)
	probes.Add("postgres", pool.Ping)
	m := metrics.New(cfg.ServiceName)
	m.WatchPool(pool)

	login := antifraud.NewLogin(cfg.AntifraudURL, cfg.AntifraudEmail, cfg.AntifraudPassword, cfg.AntifraudTimeout)
	if _, err := login.Token(); err != nil {
		// Not fatal: the bank still shows balances and catches up later.
		log.Warn("anti-fraud sign-in failed, payments will wait", slog.Any("error", err))
	} else {
		log.Info("connected to the anti-fraud system", slog.String("url", cfg.AntifraudURL))
	}
	fraud := antifraud.New(
		svcclient.New(cfg.AntifraudURL, login, cfg.AntifraudTimeout, svcclient.WithRetries(1, 300*time.Millisecond)),
		svcclient.New(cfg.AntifraudURL, login, cfg.AntifraudTimeout, svcclient.WithRetries(0, 0)),
		cfg.DailyLimit)

	bank, err := app.New(postgres.NewRepository(pool), fraud, security.NewBcrypt(cfg.BcryptCost), cfg.StartBalance, log)
	if err != nil {
		return err
	}
	settlerDone := make(chan struct{})
	go func() {
		defer close(settlerDone)
		bank.RunSettler(ctx, cfg.SettleInterval)
	}()

	router := bankhttp.NewRouter(bankhttp.Deps{Log: log, Probes: probes, Bank: bank, Tokens: tokens, Metrics: m})
	err = httpserver.Run(ctx, httpserver.Config{Addr: cfg.HTTPAddr, ShutdownTimeout: cfg.ShutdownTimeout}, router, log)
	if err != nil {
		log.Error("server failed", slog.Any("error", err))
	}
	stop()
	<-settlerDone // before the pool closes
	return err
}
