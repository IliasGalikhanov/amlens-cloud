# Backend: FinTech anti-fraud

Go 1.25, one module, three independent services.

```
platform/            shared code with no business logic
  config/            settings from environment variables
  logger/            JSON logs to stdout (Cloud Logging)
  httpserver/        server, graceful shutdown, request id, access log, panic recovery
  health/            /healthz (liveness) and /readyz (readiness)
  httpx/             JSON responses and the common error format
services/
  accounts/          clients, accounts, sign-in
    cmd/accounts/    entry point
    internal/
      domain/        entities, value objects, repository interfaces
      app/           use cases, one file per action
      infra/         adapters: PostgreSQL, external clients
      transport/http routes, handlers, DTOs
  transactions/      (planned)
  scoring/           (planned)
functions/
  receipt-ocr/       (planned) Cloud Function: Vision OCR of receipts
```

Dependencies point inward: `transport -> app -> domain`, `infra -> domain`.
`domain` imports nothing from the other layers. Go's `internal/` rule stops one
service from importing another service's code; services talk only over HTTP.

## Run

```sh
cd backend
go run ./services/accounts/cmd/accounts
curl localhost:8080/healthz
```

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `HTTP_ADDR` | `:8080` | Listen address |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `SHUTDOWN_TIMEOUT` | `10s` | Time to finish in-flight requests after SIGTERM |
| `SERVICE_NAME` | service name | Value of the `service` field in logs |

## Endpoints common to every service

| Path | Purpose |
|---|---|
| `GET /healthz` | Liveness probe: process is alive, dependencies are not checked |
| `GET /readyz` | Readiness probe: 503 while any dependency is unavailable |

Every response carries `X-Request-ID`; pass it on when calling another service.
Errors use one format: `{"error": {"code": "...", "message": "..."}}`.

## Checks

```sh
go vet ./...
go test -race ./...
```
