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

Needs PostgreSQL. For local development:

```sh
docker run --rm -d --name pg -p 55432:5432 -e POSTGRES_PASSWORD=dev postgres:17
cd backend
DATABASE_URL=postgres://postgres:dev@localhost:55432/postgres go run ./services/accounts/cmd/accounts
curl localhost:8080/readyz
```

Each service creates and migrates its own schema on start (`accounts`, ...).
Migrations are SQL files embedded in the binary; an advisory lock lets several
replicas start at once safely.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `HTTP_ADDR` | `:8080` | Listen address |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `SHUTDOWN_TIMEOUT` | `10s` | Time to finish in-flight requests after SIGTERM |
| `SERVICE_NAME` | service name | Value of the `service` field in logs |
| `DATABASE_URL` | required | PostgreSQL URL; from a Kubernetes Secret |
| `DB_MAX_CONNS` | `10` | Pool size per pod |
| `MIGRATE_ON_START` | `true` | Apply migrations at startup |
| `STARTUP_TIMEOUT` | `60s` | How long to wait for the database at startup |

## Endpoints common to every service

| Path | Purpose |
|---|---|
| `GET /healthz` | Liveness probe: process is alive, dependencies are not checked |
| `GET /readyz` | Readiness probe: 503 while any dependency is unavailable |

Every response carries `X-Request-ID`; pass it on when calling another service.
Errors use one format: `{"error": {"code": "...", "message": "..."}}`.

## accounts-service API

Money is a decimal string with up to 2 fraction digits; stored as minor units.

| Method and path | Body | Result |
|---|---|---|
| `POST /api/v1/accounts` | `holder_name`, `holder_iin`, `currency` (KZT/USD/EUR/RUB), `daily_limit` | 201 account |
| `GET /api/v1/accounts` | query: `status`, `holder_iin`, `limit` (≤200), `offset` | 200 `{items, limit, offset}` |
| `GET /api/v1/accounts/{id}` | | 200 account |
| `POST /api/v1/accounts/{id}/block` | `reason` | 200 account |
| `POST /api/v1/accounts/{id}/unblock` | | 200 account |
| `POST /api/v1/accounts/{id}/close` | | 200 account |
| `PUT /api/v1/accounts/{id}/daily-limit` | `amount` | 200 account |

Status codes: 400 malformed JSON, 404 unknown account, 409 not allowed in the
current status (`account_closed`, `account_already_blocked`, ...), 422 invalid
field (the response names it in `error.field`).

## Checks

```sh
go vet ./...
go test -race ./...
# repository tests against a real database:
TEST_DATABASE_URL=postgres://postgres:dev@localhost:55432/postgres go test ./...
```
