# Backend: FinTech anti-fraud

Go 1.25, one module, three independent services.

```
platform/            shared code with no business logic
  config/            settings from environment variables
  logger/            JSON logs to stdout (Cloud Logging)
  httpserver/        server, graceful shutdown, request id, access log, panic recovery
  health/            /healthz (liveness) and /readyz (readiness)
  httpx/             JSON responses, strict JSON decoding, common error format
  auth/              JWT issue/verify, role middleware, service tokens
  postgres/          pool, migrations with advisory lock
  svcclient/         REST calls between services: token, request id, retries
services/
  accounts/          clients, accounts, sign-in
    cmd/accounts/    entry point
    internal/
      domain/        entities, value objects, repository interfaces
      app/           use cases, one file per action
      infra/         adapters: PostgreSQL, external clients
      transport/http routes, handlers, DTOs
  transactions/      payments, transfers, withdrawals, analyst decisions
  scoring/           fraud rules, risk score and its explanation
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
DATABASE_URL=postgres://postgres:dev@localhost:55432/postgres JWT_SECRET=local-dev-secret-at-least-32-bytes-long BOOTSTRAP_ADMIN_EMAIL=admin@bank.kz BOOTSTRAP_ADMIN_PASSWORD=change-me-please go run ./services/accounts/cmd/accounts
curl localhost:8080/readyz
```

Run the other services the same way, each with its own `HTTP_ADDR`.
transactions-service also needs `ACCOUNTS_URL` and `SCORING_URL`.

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
| `JWT_SECRET` | required | HS256 key, at least 32 bytes; same Secret in every service |
| `JWT_ISSUER` | `antifraud` | `iss` claim, checked on every request |
| `JWT_TTL` | `1h` | Access token lifetime |
| `BCRYPT_COST` | `12` | Password hashing cost (accounts-service) |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | empty | First admin, created once if the email is free (accounts-service) |
| `ACCOUNTS_URL` | required | accounts-service base URL (transactions-service) |
| `ACCOUNTS_TIMEOUT` | `2s` | Timeout of one call to accounts-service |
| `SCORING_URL` | required | scoring-service base URL (transactions-service) |
| `SCORING_TIMEOUT` | `2s` | Timeout of one call to scoring-service |
| `BANK_TIME_ZONE` | `Asia/Almaty` | Bank day for the daily limit; hours for night rules |
| `REVIEW_THRESHOLD`, `DECLINE_THRESHOLD` | `40`, `80` | Risk score that sends to review / declines (scoring-service) |

## Endpoints common to every service

| Path | Purpose |
|---|---|
| `GET /healthz` | Liveness probe: process is alive, dependencies are not checked |
| `GET /readyz` | Readiness probe: 503 while any dependency is unavailable |

Every response carries `X-Request-ID`; pass it on when calling another service.
Errors use one format: `{"error": {"code": "...", "message": "..."}}`.

## Authentication

accounts-service signs users in and issues JWT access tokens (HS256). Every
service verifies tokens itself with the shared `JWT_SECRET`; send
`Authorization: Bearer <token>`. Missing or invalid token: 401; wrong role: 403.

| Role | Who | May |
|---|---|---|
| `admin` | administrator | everything, including users |
| `analyst` | fraud analyst | read accounts, block accounts |
| `service` | another backend service, Cloud Function | read and block accounts |

| Method and path | Access | Body | Result |
|---|---|---|---|
| `POST /api/v1/auth/login` | public | `email`, `password` | 200 `{access_token, token_type, expires_in, expires_at, user}` |
| `GET /api/v1/auth/me` | admin, analyst | | 200 user |
| `POST /api/v1/users` | admin | `email`, `password` (≥10 chars), `role` (admin/analyst) | 201 user |

Passwords are stored as bcrypt hashes. A wrong email and a wrong password give
the same 401 `invalid_credentials` and take the same time.

## accounts-service API

Money is a decimal string with up to 2 fraction digits; stored as minor units.

| Method and path | Access | Body | Result |
|---|---|---|---|
| `POST /api/v1/accounts` | admin | `holder_name`, `holder_iin`, `currency` (KZT/USD/EUR/RUB), `daily_limit` | 201 account |
| `GET /api/v1/accounts` | all roles | query: `status`, `holder_iin`, `limit` (≤200), `offset` | 200 `{items, limit, offset}` |
| `GET /api/v1/accounts/{id}` | all roles | | 200 account |
| `POST /api/v1/accounts/{id}/block` | all roles | `reason` | 200 account |
| `POST /api/v1/accounts/{id}/unblock` | admin | | 200 account |
| `POST /api/v1/accounts/{id}/close` | admin | | 200 account |
| `PUT /api/v1/accounts/{id}/daily-limit` | admin | `amount` | 200 account |

Status codes: 400 malformed JSON, 404 unknown account, 409 not allowed in the
current status (`account_closed`, `account_already_blocked`, ...), 422 invalid
field (the response names it in `error.field`).

## transactions-service API

| Method and path | Access | Body | Result |
|---|---|---|---|
| `POST /api/v1/transactions` | admin, service | `account_id`, `kind`, `amount`, `currency`, `merchant_name` (purchase), `counterparty_account_id` (transfer), `description`; header `Idempotency-Key` optional | 201 transaction; 200 + `Idempotency-Replayed: true` on a repeat |
| `GET /api/v1/transactions` | all roles | query: `account_id`, `status`, `limit`, `offset` | 200 `{items, limit, offset}` |
| `GET /api/v1/transactions/{id}` | all roles | | 200 transaction |
| `POST /api/v1/transactions/{id}/approve` | admin, analyst | | 200 transaction |
| `POST /api/v1/transactions/{id}/decline` | admin, analyst | `reason` | 200 transaction |

Kinds: `purchase` (needs `merchant_name`), `transfer` (needs
`counterparty_account_id`, same currency), `withdrawal`.
Statuses: `pending` → `approved` / `review` / `declined`; `review` → `approved` /
`declined`. Approved and declined are final; `decided_by` records who decided.

On create, transactions-service decides in this order and writes the
transaction once, with its decision:

1. accounts-service: unknown account or wrong currency is 422, nothing stored;
   a blocked/closed account is stored as `declined` (`account_not_active`);
   if accounts-service is unreachable it is 503 `dependency_unavailable` with
   `Retry-After`, nothing stored (reads keep working, `/readyz` stays green);
2. scoring-service: `approve` -> `approved`, `review` -> `review`
   (`review_reason: risk_score`), `decline` -> `declined`
   (`risk_score_too_high`). If scoring is unreachable the transaction goes to
   `review` with `scoring_unavailable`: unchecked money is never approved;
3. daily limit: today's non-declined amount plus this one above the limit is
   `declined` (`daily_limit_exceeded`). A per-account database lock makes the
   check hold under parallel requests on any number of replicas.

The same `Idempotency-Key` for the same account returns the original
transaction; with a different body it is 409 `idempotency_conflict`.

## scoring-service API

Rules are data: administrators change them at run time, no redeploy. The
scores of the rules that fire are added up (capped at 100); the thresholds
turn the score into `approve`, `review` or `decline`. Every evaluation is
stored with the rules that fired, so each decision can be explained.

| Kind | Params | Fires when |
|---|---|---|
| `amount_above` | `{"min_amount": "500000.00", "currency": "KZT"}` | amount in that currency is at least `min_amount` |
| `velocity` | `{"max_count": 5, "window_minutes": 10}` | the account already made `max_count` transactions in the window |
| `night_time` | `{"from_hour": 0, "to_hour": 6}` | local bank time is in `[from_hour, to_hour)`; may wrap midnight |
| `merchant_keywords` | `{"keywords": ["casino", "bet"]}` | merchant name contains a keyword (case-insensitive) |

The first migration seeds four rules: Large amount (40), Burst of
transactions (50), Night time (15), High-risk merchant (60).

| Method and path | Access | Body | Result |
|---|---|---|---|
| `GET /api/v1/rules` | admin, analyst | | 200 `{items}` |
| `GET /api/v1/rules/{id}` | admin, analyst | | 200 rule |
| `POST /api/v1/rules` | admin | `name`, `kind`, `params`, `score` (1-100), `enabled` (default true) | 201 rule |
| `PUT /api/v1/rules/{id}` | admin | same as create | 200 rule |
| `GET /api/v1/policy` | all roles | | 200 `{review_at, decline_at, max_score}` |
| `POST /api/v1/evaluations` | admin, service | `transaction_id`, `account_id`, `kind`, `amount`, `currency`, `merchant_name`, `counterparty_account_id`, `occurred_at` | 200 `{score, decision, hits}` |
| `GET /api/v1/evaluations/{transaction_id}` | all roles | | 200 evaluation with `hits[].detail` |

`POST /api/v1/evaluations` is idempotent per `transaction_id`: a repeated call
returns the stored result even if rules changed in between.

## Checks

```sh
go vet ./...
go test -race ./...
# repository tests against a real database:
TEST_DATABASE_URL=postgres://postgres:dev@localhost:55432/postgres go test ./...
```
