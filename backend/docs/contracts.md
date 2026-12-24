# Backend contracts for infrastructure and operations

What the Cloud Architect (role 1) and the DevOps/SRE engineer (role 3) need
to run the backend. The backend owner keeps this page in step with the code.

## Components

```
                 internet (HTTPS, TLS from Certificate Manager)
                                  |
                   Application Load Balancer / API Gateway
        /api/v1/auth, /api/v1/users,   /api/v1/transactions,   /api/v1/rules,
        /api/v1/accounts               /api/v1/receipts,       /api/v1/policy,
                                       /api/v1/stats           /api/v1/evaluations
              |                              |                        |
      accounts-service  <--GET--  transactions-service  --POST-->  scoring-service
              |                     |            |                     |
              +-----------+---------+            |                     |
                          |                      |  signed links       |
             Managed PostgreSQL (one cluster,    v                     |
             schema per service) <---------- Object Storage            |
                          ^                 raw-uploads --trigger--> receipt-ocr
                          +------------------------------------------- (Cloud Function)
                                  scoring schema        |  PUT /api/v1/receipts/{id}/result
                                                        +--> through the load balancer
```

The load balancer routes by path prefix:

| Path prefix | Service |
|---|---|
| `/api/v1/auth`, `/api/v1/users`, `/api/v1/accounts`, `/api/v1/monitoring` | accounts-service |
| `/api/v1/transactions`, `/api/v1/receipts`, `/api/v1/stats` | transactions-service |
| `/api/v1/rules`, `/api/v1/policy`, `/api/v1/evaluations` | scoring-service |

`/api/v1/stats` (overview statistics) is new: it goes to transactions-service
next to `/api/v1/transactions`.

| Component | Source | Build | Listens |
|---|---|---|---|
| accounts-service | `backend/services/accounts` | `go build ./services/accounts/cmd/accounts` | `:8080` |
| transactions-service | `backend/services/transactions` | `go build ./services/transactions/cmd/transactions` | `:8080` |
| scoring-service | `backend/services/scoring` | `go build ./services/scoring/cmd/scoring` | `:8080` |
| receipt-ocr | `backend/functions/receipt-ocr` (own `go.mod`) | zip of the folder, entry point `index.Handler` | trigger |

All three services are built from the `backend` module (`go.mod` there, Go
1.25). They need no C libraries (`CGO_ENABLED=0`), embed their SQL
migrations and time zone data, read no files at run time and can run as a
non-root user on a read-only file system. A multi-stage Dockerfile with a
`distroless/static` or `alpine` final stage fits.

## Kubernetes

| Setting | Value | Why |
|---|---|---|
| Container port | 8080 (`HTTP_ADDR`) | same in every service |
| Liveness | `GET /healthz` | process only; never checks the database |
| Readiness | `GET /readyz` | 503 while its own PostgreSQL is unreachable; the pod stops getting traffic but is not restarted |
| Metrics | `GET /metrics` (Prometheus format) | scrape every 15-30 s; do not route it through the public load balancer |
| API description | `GET /openapi.yaml` | for Swagger UI / Postman |
| Shutdown | SIGTERM, in-flight requests get `SHUTDOWN_TIMEOUT` (10 s) | set `terminationGracePeriodSeconds: 20`; a `preStop` sleep of ~5 s lets the endpoints update first |
| State | none in the pod | any number of replicas; HPA on CPU (target 60 %, 2-5 pods) is safe |
| Suggested resources | requests 100m CPU / 128Mi, limits 500m / 256Mi | measure under the load test and adjust |

Startup: each pod connects to PostgreSQL (waits up to `STARTUP_TIMEOUT`,
60 s) and applies its migrations. An advisory lock lets many replicas start
at once; only the first applies a migration. Set `MIGRATE_ON_START=false`
if migrations should run from a Job instead.

Inside the cluster services call each other by Service name:

| Caller | Callee | Calls | Env on the caller |
|---|---|---|---|
| transactions-service | accounts-service | `GET /api/v1/accounts/{id}` | `ACCOUNTS_URL=http://accounts-service:8080` |
| transactions-service | scoring-service | `POST /api/v1/evaluations` | `SCORING_URL=http://scoring-service:8080` |
| receipt-ocr | transactions-service | `PUT /api/v1/receipts/{id}/result` | `TRANSACTIONS_URL=https://<public API host>` |

Calls carry a service JWT and `X-Request-ID`, time out after 2 s and are
retried on network errors and 502/503/504, so deleting one pod during the
failover test is invisible to users. If accounts-service is down,
transactions answers 503 with `Retry-After` and stays ready; if
scoring-service is down, new transactions go to `review`.

## Configuration

ConfigMap (plain settings) and Secret (marked **secret**). Defaults in brackets.

**All services**

| Variable | Notes |
|---|---|
| `DATABASE_URL` **secret** | per service, see PostgreSQL below |
| `JWT_SECRET` **secret** | at least 32 bytes, the **same** in all three services and the function |
| `JWT_ISSUER` [antifraud], `JWT_TTL` [1h] | |
| `HTTP_ADDR` [:8080], `LOG_LEVEL` [info], `SHUTDOWN_TIMEOUT` [10s] | |
| `DB_MAX_CONNS` [10], `MIGRATE_ON_START` [true], `STARTUP_TIMEOUT` [60s] | pool size is per pod: 5 pods x 10 = 50 connections |

**accounts-service**: `BCRYPT_COST` [12]; `BOOTSTRAP_ADMIN_EMAIL` and
`BOOTSTRAP_ADMIN_PASSWORD` **secret**, optional, create the first admin once.
Admin monitoring screen, all optional: `PROMETHEUS_URL` [empty, the screen says
"not connected"], `K8S_NAMESPACE` [`antifraud`], `TERRAFORM_STATUS_FILE` (summary
from `scripts/terraform-status.mjs`), `GRAFANA_URL` (link on the screen). Readiness
does not depend on them.

**transactions-service**: `ACCOUNTS_URL`, `SCORING_URL` (required),
`ACCOUNTS_TIMEOUT`, `SCORING_TIMEOUT` [2s], `BANK_TIME_ZONE` [Asia/Almaty],
`S3_ENDPOINT` [storage.yandexcloud.net], `S3_REGION` [ru-central1],
`S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` **secret**, `RECEIPTS_BUCKET`
[raw-uploads], `RECEIPT_UPLOAD_TTL` [15m], `RECEIPT_DOWNLOAD_TTL` [5m].

**scoring-service**: `REVIEW_THRESHOLD` [40], `DECLINE_THRESHOLD` [80],
`BANK_TIME_ZONE` [Asia/Almaty].

**receipt-ocr**: see `backend/functions/receipt-ocr/README.md`
(`TRANSACTIONS_URL`, `JWT_SECRET` from Lockbox, `FOLDER_ID`, ...).

## PostgreSQL

One Managed PostgreSQL cluster (master + replica in another zone), one
database, one schema per service. Each service creates and migrates only its
own schema: `accounts`, `transactions`, `scoring`. Recommended: one database
user per service that owns its schema (needs `CREATE` on the database for
the first `CREATE SCHEMA`), so a bug in one service cannot touch another's
tables.

`DATABASE_URL` example for Managed PostgreSQL with automatic failover:

```
postgres://transactions_svc:<password>@c-<cluster-id>.rw.mdb.yandexcloud.net:6432/amlens?sslmode=verify-full&sslrootcert=/etc/ssl/yandex/root.crt
```

The `c-<id>.rw` host always points to the current master. Alternatively list
all hosts with `target_session_attrs=read-write`. During a master switch
requests fail for a few seconds and `/readyz` turns red, then the pool
reconnects; connections are also recycled every 30 min.

Security group: port 6432 (pooler) / 5432 only from the Kubernetes node
subnets and the function's subnet.

## Object Storage

| Bucket | Access | Lifecycle |
|---|---|---|
| `raw-uploads` | private; written and read only through links signed by transactions-service; read by the function | delete or move to cold storage after 30 days |
| `processed-data` | private; written by the function | cold storage after 30 days |

CORS on `raw-uploads`: allow `PUT` with header `Content-Type` from the
frontend origin, once the browser uploads directly.

## Service accounts (least privilege)

| Account | Used by | Roles |
|---|---|---|
| `sa-k8s-nodes` | node group | `container-registry.images.puller` |
| `sa-receipts-signer` | static access key in the transactions Secret | `storage.uploader` on bucket `raw-uploads` only (includes read) and `kms.keys.encrypterDecrypter` on its key (a signed PUT encrypts, a signed GET decrypts) |
| `sa-functions` | receipt-ocr | `storage.viewer` on `raw-uploads`, `storage.uploader` on `processed-data`, `ai.vision.user` in the folder, `lockbox.payloadViewer` on the JWT secret |
| `sa-trigger` | Object Storage trigger | `functions.functionInvoker` on receipt-ocr |

## Observability

Logs: one JSON object per line on stdout. Fields: `time`, `level`
(`INFO`, `WARN`, `ERROR`), `msg`, `service`, and for requests `method`,
`path`, `status`, `duration_ms`, `request_id`. 5xx answers are logged as
ERROR, 4xx as WARN. The same `request_id` appears in every service a
request passed through. Cloud Logging filter for the demo:
`level = "ERROR"` or `json_payload.request_id = "<id>"`.

Metrics (every series has `service`):

| Metric | Use |
|---|---|
| `http_requests_total{method, route, code}` | RPS and 5xx rate per route |
| `http_request_duration_seconds{method, route}` | latency (p95) |
| `http_requests_in_flight` | load right now |
| `outbound_requests_total{target, outcome}` | calls between services: `ok`, `client_error`, `server_error`, `network_error` |
| `outbound_request_duration_seconds{target}` | latency of those calls |
| `db_pool_connections{state}` | `acquired` close to `max` means the pod waits for the database |
| `antifraud_transactions_total{status, reason}` | decisions: approved, review, declined and why |
| `antifraud_reviews_total{decision}` | analyst decisions |
| `antifraud_receipts_total{status}` | receipt verdicts |
| `antifraud_evaluations_total{decision}`, `antifraud_rule_hits_total{kind, rule}` | how the rules behave |
| `antifraud_account_actions_total{action}`, `antifraud_logins_total{result}` | account changes; failed sign-ins |
| `go_*`, `process_*` | runtime: memory, goroutines, CPU |

Suggested alerts besides node CPU/RAM:

- 5xx above 1 % of requests for 5 minutes;
- p95 latency above 1 s for 5 minutes;
- `outbound_requests_total{outcome="network_error"}` growing: a service is down;
- `antifraud_transactions_total{reason="scoring_unavailable"}` growing;
- failed sign-ins above 20 per minute.

## Load test target

The best endpoint for the HPA demo is `POST /api/v1/transactions` with a
service or admin token: it touches all three services and the database.
`GET /api/v1/accounts/{id}` is a cheap read-only alternative.

Keep `POST /api/v1/rules/simulate` out of load tests: it is the heaviest
call. It replays up to 50 000 evaluations with one to five history queries
each (4 in parallel, so it holds up to 4 database connections) and stops
after 25 s. Locally 48 000 evaluations take about 20 s. Get an admin
token from `POST /api/v1/auth/login`.
