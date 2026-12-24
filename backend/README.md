# Backend: FinTech anti-fraud

Go 1.25, one module, three independent services and one Cloud Function.

For infrastructure and operations (ports, probes, variables, secrets,
PostgreSQL, buckets, service accounts, metrics, alerts) see
[docs/contracts.md](docs/contracts.md).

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
  objectstore/       presigned links to private S3 objects (Yandex Object Storage, any S3)
  metrics/           Prometheus metrics: HTTP by route, calls between services, DB pool
services/
  accounts/          clients, accounts, sign-in
    cmd/accounts/    entry point
    internal/
      domain/        entities, value objects, repository interfaces
      app/           use cases, one file per action
      infra/         adapters: PostgreSQL, external clients
      transport/http routes, handlers, DTOs
  transactions/      payments, transfers, withdrawals, analyst decisions, cash receipts
  scoring/           fraud rules, risk score and its explanation
functions/
  receipt-ocr/       Cloud Function: Vision OCR of receipts (own go.mod, see its README)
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
| `PROMETHEUS_URL`, `GRAFANA_URL`, `K8S_NAMESPACE`, `TERRAFORM_STATUS_FILE` | empty (`antifraud` for the namespace) | Admin monitoring screen (accounts-service), see `deploy/monitoring/prometheus/README.md` |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | empty | First admin, created once if the email is free (accounts-service) |
| `ACCOUNTS_URL` | required | accounts-service base URL (transactions-service) |
| `ACCOUNTS_TIMEOUT` | `2s` | Timeout of one call to accounts-service |
| `SCORING_URL` | required | scoring-service base URL (transactions-service) |
| `SCORING_TIMEOUT` | `2s` | Timeout of one call to scoring-service |
| `BANK_TIME_ZONE` | `Asia/Almaty` | Bank day for the daily limit; hours for night rules |
| `S3_ENDPOINT` | `storage.yandexcloud.net` | Object Storage endpoint (transactions-service) |
| `S3_REGION` | `ru-central1` | Region used for signing |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | required | Static key of the service account with access to the bucket; from a Secret |
| `S3_USE_SSL` | `true` | `false` only for a local S3 |
| `S3_PUBLIC_ENDPOINT` | empty | Host to put in links if clients reach storage by another name |
| `RECEIPTS_BUCKET` | `raw-uploads` | Private bucket for receipt files |
| `RECEIPT_UPLOAD_TTL`, `RECEIPT_DOWNLOAD_TTL` | `15m`, `5m` | Lifetime of signed links |
| `REVIEW_THRESHOLD`, `DECLINE_THRESHOLD` | `40`, `80` | Risk score that sends to review / declines (scoring-service) |

## Endpoints common to every service

| Path | Purpose |
|---|---|
| `GET /healthz` | Liveness probe: process is alive, dependencies are not checked |
| `GET /readyz` | Readiness probe: 503 while any dependency is unavailable |
| `GET /metrics` | Prometheus metrics (keep it off the public load balancer) |
| `GET /openapi.yaml` | OpenAPI 3 description of the service's API |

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
| `GET /api/v1/monitoring/overview` | admin | `?range=15m\|1h\|6h\|24h` | 200 load, Kubernetes and Terraform summary |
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

### Statistics

Aggregates for the overview screens, computed in PostgreSQL (one query
each) instead of in the browser. Access: admin and analyst.

| Method and path | Query | Result |
|---|---|---|
| `GET /api/v1/stats/summary` | `from`, `to` | 200 `{from, to, current, previous, waiting}`: totals by status and sums in review or declined per currency, for the window and the same length before it; the review queue now |
| `GET /api/v1/stats/activity` | `from`, `to`, `bucket` (`hour` default, `day`) | 200 `{bucket, time_zone, items[{start, total, by_status}]}` |
| `GET /api/v1/stats/scores` | `from`, `to`, `width` (5, 10 default, 20) | 200 `{bins[{from, to, count}], unscored}`; the last bin includes 100 |
| `GET /api/v1/stats/heatmap` | `from`, `to` | 200 `{time_zone, cells}`: 168 cells, weekday (ISO, 1 = Monday) by hour, `count` and `flagged` (review or declined) |

The window is `from` (inclusive) .. `to` (exclusive), RFC 3339; by default the
24 hours before now. At most 92 days, and 7 days for hourly buckets;
otherwise 422 `validation_failed` with `field` `from` or `to`. Buckets,
weekdays and hours follow `BANK_TIME_ZONE`; empty buckets come as zeros.
Money is never summed across currencies.

## Cash receipts

A purchase can be confirmed with a photo or scan of its cash receipt. Files
never pass through the service: it signs short-lived links to one exact
object in the private `raw-uploads` bucket.

1. `POST /api/v1/transactions/{id}/receipts` with `{"content_type": "image/jpeg"}`
   (jpeg, png or pdf) returns `upload.url`. The client sends
   `PUT <url>` with the same `Content-Type` and the file within 15 minutes.
   The object key is `receipts/{transaction_id}/{receipt_id}-{random}.{ext}`.
2. The storage trigger starts the OCR Cloud Function. It reads the receipt
   and reports what it found with `PUT /api/v1/receipts/{id}/result`
   (service token): `object_key`, `readable`, `total`, `currency`,
   `issued_at`, `fiscal_sign`, `seller_bin`, `merchant_name`.
3. transactions-service compares the receipt with the transaction and stores
   the verdict: `verified`, `mismatch` (with codes `amount_mismatch`,
   `currency_mismatch`, `date_mismatch` (more than 24 h apart),
   `fiscal_sign_missing`, `seller_bin_invalid`) or `unreadable`.
4. `GET /api/v1/transactions/{id}/receipt` shows the verdict and, once the
   file was processed, a 5-minute `download_url`.

After `unreadable` (or before the first file arrives) the client may ask for a
new link; it gets a new object key, and a late result for the old file is
rejected. A second result for the same receipt is 409
`receipt_already_processed`, which the function treats as done.

| Method and path | Access |
|---|---|
| `POST /api/v1/transactions/{id}/receipts` | all roles |
| `GET /api/v1/transactions/{id}/receipt` | all roles |
| `PUT /api/v1/receipts/{id}/result` | service |

Needed from the infrastructure: buckets `raw-uploads` and `processed-data`
without public access; a service account with a static access key that can
write `raw-uploads` (transactions-service signs with it); a lifecycle rule for
old receipts; CORS on `raw-uploads` allowing `PUT` from the frontend origin
when the browser uploads directly.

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
| `transfer_cycle` | `{"max_length": 4, "window_hours": 168}` | a transfer A -> B closes a loop: B already sent money back to A through at most `max_length - 1` transfers |
| `fraud_ring` | `{"min_members": 4, "min_transfers": 6, "window_hours": 168}` | sender and receiver share a Louvain community of at least `min_members` accounts with at least `min_transfers` transfers inside |
| `ml_model` | `{"min_risk": 10}` | the trained model gives at least `min_risk` percent fraud probability; KZT only |

Migrations seed seven rules: Large amount (40), Burst of transactions (50),
Night time (15), High-risk merchant (60), Money returns to sender (60),
Fraud ring (50), Fraud model (40).

`ml_model` is a logistic regression trained on synthetic data in
[ml/fraud_model.ipynb](../ml/fraud_model.ipynb). It weighs the amount, the
usual amount of the account, bursts, the hour and new recipients together, so
it can notice a transaction that stays below every fixed limit. The weights
are built into the binary from `services/scoring/internal/fraudmodel/model.json`.
To retrain, run the notebook, replace that file and run the tests: they compare
Go with the answers of scikit-learn. With 40 points the model alone sends to
review. It never declines: unless the other rules reach the decline threshold
by themselves, the score stops one point below it. Its quality on real fraud
is unknown.

Graph rules look only at transfers. For each evaluation scoring loads the
transfer neighbourhood of the sender and receiver within the window (a few
hops, at most 2000 edges), so the cost does not grow with the whole history.
Communities use Louvain (ported from the AMLens prototype) with resolution
0.7: plain modularity splits a small, almost complete ring as soon as one
outside account touches it.

| Method and path | Access | Body | Result |
|---|---|---|---|
| `GET /api/v1/rules` | admin, analyst | | 200 `{items}` |
| `GET /api/v1/rules/stats` | admin, analyst | query: `from`, `to` (as in transactions statistics: default the last 24 h, at most 92 days) | 200 `{evaluations, items[{rule_id, name, kind, enabled, hits, points, by_decision}]}`: every rule, including those with 0 hits, most hits first |
| `POST /api/v1/rules/simulate` | admin, analyst | `from`, `to` (at most 31 days), `changes[{op: replace\|add\|disable, rule_id, rule}]`, `policy{review_at, decline_at}`, `sample` (0-100, default 25) | 200 `{evaluations, before, after, transitions, daily, rules, changed, incomplete}` |
| `GET /api/v1/rules/{id}` | admin, analyst | | 200 rule |
| `POST /api/v1/rules` | admin | `name`, `kind`, `params`, `score` (1-100), `enabled` (default true) | 201 rule |
| `PUT /api/v1/rules/{id}` | admin | same as create | 200 rule |
| `GET /api/v1/policy` | all roles | | 200 `{review_at, decline_at, max_score}` |
| `POST /api/v1/evaluations` | admin, service | `transaction_id`, `account_id`, `kind`, `amount`, `currency`, `merchant_name`, `counterparty_account_id`, `occurred_at` | 200 `{score, decision, hits}` |
| `GET /api/v1/evaluations/{transaction_id}` | all roles | | 200 evaluation with `hits[].detail` |

`POST /api/v1/evaluations` is idempotent per `transaction_id`: a repeated call
returns the stored result even if rules changed in between. Evaluations keep
the facts the rules looked at, the merchant name included (migration 0005;
older evaluations have `''`), so past decisions can be replayed.

`POST /api/v1/rules/simulate` answers "what if": it re-scores the stored
evaluations of a window with the current rules after `changes` and the
thresholds after `policy`, and compares scoring's decisions before and after
(totals, transitions, per bank day, hits per rule and a sample of changed
operations, biggest score change first). It only reads: nothing is stored
and no metric moves. Facts are rebuilt with the same history loaders as live
scoring. Rules in `changes` are validated like `POST /api/v1/rules`, with
fields named `changes[i].rule.<field>`; a name clash is 409
`rule_name_taken`. More than 50 000 evaluations in the window, or a replay
longer than 25 s, is 422 on `to`. Purchases stored before merchant names were kept are counted in
`incomplete` (`merchant_name_missing`) when a `merchant_keywords` rule is
enabled: for them that rule cannot fire.

## Checks

```sh
go vet ./...
go test -race ./...
# the Cloud Function is a separate module:
cd functions/receipt-ocr && go vet ./... && go test ./...
# repository tests against a real database:
TEST_DATABASE_URL=postgres://postgres:dev@localhost:55432/postgres go test ./...
```
