# Cloud coordination

## Existing integration contract

| Area | Observed repository behavior |
|---|---|
| Go | `backend/` builds a statically linked binary with Go 1.25 and CGO disabled, served by Alpine 3.22 with CA certificates, UID/GID 10001, TCP 8000. Direct local serving defaults to `127.0.0.1:8000`; the image supplies `--addr 0.0.0.0:8000`. |
| Frontend | `frontend/` uses Node 24 for build and Caddy 2 Alpine for runtime, as UID/GID 10001 on TCP 8080. Caddy needs writable `/data`, `/config` and `/tmp` mount points and expects upstream `backend:8000`. Vite development serves normally on 5173 and proxies `/api`. |
| Environment | Go reads `ANALYSIS_DATABASE`, `ANALYSIS_STORAGE_DIR`, `CORS_ORIGINS`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL`, and `OPENAI_TIMEOUT_SECONDS`. Frontend build inputs are `VITE_API_BASE_URL` (empty for same origin) and `VITE_API_MOCK` (false). Compose uses `APP_PORT`, `DEMO_PORT` and `DOMAIN`. |
| State | Persist `/var/lib/amlens/analyses.db` in a single-writer volume; `/tmp/uploads` holds transient inputs. Preserve UID/GID 10001 write access, temp capacity and graceful termination. SQLite stores Gob snapshots and CSV. Only one API process is supported. |
| HTTP probes | Go `GET /api/health` for API readiness and ALB via Caddy; Caddy `GET /healthz` for frontend container health. |
| HTTP routes | GET `/api/analysis`, `/api/analyses`, `/api/nodes/{gid}`, `/api/exports/{name}`, `/api/health`. POST `/api/analyze`, `/api/analyses/{id}/activate`, `/api/ask`. The analyze operation takes three Parquet files, with 25 MiB per-file and 76 MiB per-request limits, and completes synchronously. |
| Cloud gaps | Existing regular mode has no login, workspace isolation, PostgreSQL driver, receipt contract, Yandex Vision integration, function package, signed upload broker or Kubernetes manifests. Public Compose runs synthetic read-only mode and disables AI. |

The detailed contracts are in [backend HTTP documentation](../backend/docs/data_contract.md), [Compose](../compose.yaml) and [deployment](deployment.md). Backend & Serverless owns `backend/`, its HTTP/data contracts, analytics, database and receipt implementation. DevOps & SRE owns Dockerfiles as deployment artifacts, Compose and Caddy changes, `deploy/`, application manifests and `.github/workflows/ci.yml`. Frontend owns `frontend/src/` and its user-visible feature changes. The infrastructure change leaves those files intact.

## Backend & Serverless handoff

1. Define persistence ownership and runtime SQL privileges. Preserve API behavior, analysis activation/history, and rollback on storage failure. Agree on a one-way copy and rollback strategy for authorized SQLite data before cutting over. Keep the current SQLite image on one API replica until the replacement adapter and concurrency behavior are verified.
2. Package `receipt-ocr` as a local ZIP or an immutable private Object Storage object with a SHA-256. Provide the public transactions API origin, matching JWT issuer, shared Lockbox JWT reference and dead-letter queue ARN. Use a synthetic upload to verify trigger delivery, archive creation, result reporting and idempotency. See the [function](../backend/functions/receipt-ocr/README.md) and [Terraform module](../terraform/modules/receipts/README.md).
3. Agree on a broker for short-lived presigned PUTs. Authenticate the caller, authorize the upload, allocate a unique key under the receipt prefix, constrain the signature to that method and object, and return a short expiry. Enforce format and size before processing. Callers upload with the required signed headers. Confirm the broker retrieves ephemeral S3 credentials with a narrow session policy or uses protected short-lived signing material, and tests KMS upload access. Return a read URL only through a separately authorized read path. Enable the bucket's optional exact-origin CORS only if a browser uploads directly. The current Parquet API is independent of receipt uploads. [Yandex presigned URLs](https://yandex.cloud/en/docs/storage/concepts/pre-signed-urls)

### Prepared Backend & Serverless messages

> Hello! For PostgreSQL persistence, I propose changing `backend/internal/infrastructure/history/`, `backend/cmd/amlens/main.go` and the backend deployment configuration as follows: add a PostgreSQL history adapter and migrations, keep the SQLite adapter for the existing deployment, and use a scoped runtime login with verified TLS and reconnect handling. This is required because application history and active-analysis state currently use SQLite and one API process. I will verify it using the existing history/API contract tests, a synthetic SQLite migration, and a controlled failover test against the managed read/write FQDN. Could you implement this change, or authorize me to make it in my branch and submit a PR?

> Hello! For receipt processing, please provide the function package, transactions API HTTPS origin, and shared JWT issuer and Lockbox entry reference. Please include the authorized signed-upload broker contract and idempotency rules. I will verify the integration with a synthetic signed upload, duplicate trigger delivery, a processed object read-back by an authorized operator, and the receipt verdict returned by transactions-service.

## DevOps & SRE handoff

| Pipeline input | Terraform output or contract |
|---|---|
| Cluster | `terraform output -json kubernetes` provides ID, name, private endpoint, node group IDs and connection command. From an approved routed runner use `yc managed-kubernetes cluster get-credentials --id <cluster-id> --internal`. |
| Images | `terraform output -json registry` provides registry ID/address. Build both images from the repo root and push to the environment registry with immutable tags or digests. |
| CI | `terraform output -json accounts` provides `ci` and `gwin` service account IDs. Configure short-lived pipeline auth and namespace RBAC. Keep application deploy permissions separate from Terraform. |
| ALB | `terraform output -json edge` provides ALB ID, domain, IP, Certificate Manager ID, target group ID and NodePort. Install Gwin in namespace `gwin` with Kubernetes service account `gwin` and workload identity. Configure only Service attachment to the Terraform target group. |
| Frontend Service | `type: NodePort`, default `30808` to Caddy TCP 8080. Set `gwin.yandex.cloud/attach.targetGroup.id` to `edge.target_group_id` and `gwin.yandex.cloud/attach.targetGroup.dontUpdatePaths` to `name,description` so Terraform manages the group metadata. Keep default internal node IP targeting. Coordinate pod placement and readiness so eligible nodes have a ready Caddy pod. |
| Backend Service | Private ClusterIP/DNS name `backend` exposing TCP 8000 in the frontend namespace. Caddy serves same-origin API. Use `/healthz` for Caddy and `/api/health` for Go. |
| Persistence and isolation | One Go replica with SQLite/PVC until migration. Use internal/team ingress or read-only synthetic demo for approved public traffic. Confirm Kubernetes NetworkPolicies, backup/restore, pod topology, PDBs and Monium telemetry before prod acceptance. |
| Functional verification | Check application boot, synthetic Parquet upload where authorized, client details, CSV, history after restart, demo read-only behavior and large request limits through ALB. Test /8-or-narrower configured CIDRs from authorized networks and denied access from a separate source. |

[Gwin Service attachment](https://yandex.cloud/en/docs/application-load-balancer/tools/gwin/gwin-alb-attachment) · [Gwin installation and authentication](https://yandex.cloud/en/docs/application-load-balancer/tools/gwin/quickstart)

### Prepared DevOps & SRE message

> Hello! For Kubernetes delivery, I propose changing the application manifests under `deploy/` and the delivery workflow under `.github/workflows/` as follows: publish both images to the Terraform registry, use the private cluster runner and namespace RBAC, attach the Caddy NodePort to the Terraform target group with Gwin workload identity, keep the backend private, mount SQLite on a single-writer PVC, wire the two health probes, and add default-deny workload rules and Monium telemetry. This is required because Compose service discovery, volumes, and health checks need Kubernetes equivalents while the workload still uses SQLite. I will verify it using registry digest pulls, private cluster access, ALB target health, and synthetic smoke tests including restart recovery and denied access. Could you implement this change, or authorize me to make it in my branch and submit a PR?
