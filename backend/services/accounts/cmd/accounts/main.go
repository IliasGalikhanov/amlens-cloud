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

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/config"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/health"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/httpserver"
	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/logger"
	accountshttp "github.com/IliasGalikhanov/amlens-cloud/backend/services/accounts/internal/transport/http"
)

const serviceName = "accounts-service"

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.LoadBase(serviceName)
	if err != nil {
		return err
	}
	log := logger.New(cfg.ServiceName, cfg.LogLevel)

	// SIGTERM comes from Kubernetes on pod deletion and rolling updates.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	probes := health.NewRegistry(2 * time.Second)
	router := accountshttp.NewRouter(log, probes)

	err = httpserver.Run(ctx, httpserver.Config{
		Addr:            cfg.HTTPAddr,
		ShutdownTimeout: cfg.ShutdownTimeout,
	}, router, log)
	if err != nil {
		log.Error("server failed", slog.Any("error", err))
	}
	return err
}
