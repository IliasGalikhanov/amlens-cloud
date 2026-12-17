# AMLens Cloud: FinTech anti-fraud on Yandex Cloud

Topic 4 of the "Production-grade cloud infrastructure" project. Bank
analysts see accounts and transfers, every transfer is scored by rules with
an explanation, and a cash receipt attached to a purchase is read by Yandex
Vision OCR and checked against the transaction.

| Part | What it is |
|---|---|
| accounts-service | clients, accounts, limits, sign-in (JWT, roles) |
| transactions-service | transfers, review decisions, receipt upload links and results, statistics |
| scoring-service | risk rules, scores with explanations, rule backtest |
| receipt-ocr | Cloud Function: new object in `raw-uploads` -> Vision OCR -> result to transactions-service |
| AERO console | React analyst console served by Caddy |

Go 1.25, PostgreSQL (one schema per service), React 19 + TypeScript.
In the cloud: Managed Kubernetes, Managed PostgreSQL (single host in dev, master + replica in prod),
Object Storage, Cloud Functions, Vision, ALB with a Certificate Manager
certificate, Container Registry, Monitoring and Cloud Logging, all created
with Terraform.

```
 internet --HTTPS--> Terraform ALB --> frontend NodePort 30084 --> Caddy :8080
                                                                    |-- accounts-service
                                                                    |-- transactions-service
                                                                    +-- scoring-service
 raw-uploads --trigger--> receipt-ocr --Vision OCR--> PUT /api/v1/receipts/{id}/result
```

Details: [backend contracts](backend/docs/contracts.md) (ports, probes,
variables, routing) and [cloud architecture](docs/cloud-architecture.md).

## Run locally with Docker

Requires Docker Engine with Compose v2, or Docker Desktop with Linux containers.
From the repository root:

```sh
docker compose -f deploy/docker/compose.yaml up --build -d
```

| URL | What |
|---|---|
| http://localhost:8080 | AERO console, sign in as `admin@bank.kz` / `change-me-please` |
| http://localhost:8081/readyz | accounts-service (8082 transactions, 8083 scoring) |
| http://localhost:8081/openapi.yaml | API description of a service |

The console routes `/api/v1/*` to the services in both Compose and
Kubernetes. These credentials and `JWT_SECRET` are development-only values
from the compose file; real ones live in the Kubernetes Secret. Receipt
upload needs Object Storage, so it is not available locally. Ports can be
changed with `CONSOLE_PORT`, `ACCOUNTS_PORT`, `TRANSACTIONS_PORT` and
`SCORING_PORT`.

```sh
docker compose -f deploy/docker/compose.yaml logs -f transactions
docker compose -f deploy/docker/compose.yaml down            # keep the database
docker compose -f deploy/docker/compose.yaml down --volumes  # delete it
```

Without Docker: service development is described in
[backend/README.md](backend/README.md), console development (Vite plus
`npm run backend`, which starts the real services with PostgreSQL and MinIO,
so receipt upload works too) in [frontend/README.md](frontend/README.md).

## Deploy to Yandex Cloud

Order of the first deployment; each step links to its full instructions.

1. **Infrastructure**: [terraform/README.md](terraform/README.md). State
   bucket (`terraform/bootstrap`), then `terraform/environments/dev` or
   `prod`: VPC, NAT, security groups, service accounts, Kubernetes,
   Container Registry, PostgreSQL, buckets, receipt function and trigger.
2. **Monitoring and logs**: [deploy/README.md](deploy/README.md#monitoring-and-logging).
   Dashboard and log group from `deploy/monitoring/terraform`, Fluent Bit
   for pod logs, two alert rules.
3. **Kubernetes**: [deploy/README.md](deploy/README.md#kubernetes). Namespace,
   Secret from `deploy/k8s/secret.example.yaml`, then
   [attach the frontend Service to the Terraform ALB with Gwin](deploy/README.md#bootstrap-and-attach-the-console).
4. **CI/CD**: set the GitHub secrets and variables listed in
   [deploy/README.md](deploy/README.md#cicd). After that every push to
   `main` runs `.github/workflows/deploy.yml`:

| Stage | What |
|---|---|
| Test & Lint | Go vet and tests (services and function), console tests and build, publication check, Terraform fmt/validate, hadolint, kubeconform, container smoke test |
| Build & Push | 4 images to `cr.yandex/<registry-id>/...:<commit SHA>` |
| Deploy | Rolling Update (`maxUnavailable: 0`), `rollout status`, automatic `rollout undo` on failure |

Roll back by hand: `kubectl -n antifraud rollout undo deployment/<name>`.

## Defense demo

- Failover (delete a pod, PostgreSQL master switch) and load test with HPA
  2 -> 5 pods: [deploy/load/DEMO.md](deploy/load/DEMO.md)
- Terraform plan and apply on dev: [docs/cloud-defense-runbook.md](docs/cloud-defense-runbook.md)
- Log filtering by `ERROR`: [deploy/monitoring/logging/queries.md](deploy/monitoring/logging/queries.md)

## Checks and limitations

The same checks run in CI on every push and pull request:

```sh
cd backend && go vet ./... && go test -race ./... && cd ..
cd backend/functions/receipt-ocr && go vet ./... && go test ./... && cd ../../..
cd frontend && npm ci && npm test && npm run build && cd ..
node --test scripts/check-publication.test.mjs
node scripts/check-publication.mjs
node deploy/docker/smoke.mjs          # builds all images, needs Docker
```

`smoke.mjs` starts the whole stack with PostgreSQL in a throwaway Compose
project, checks readiness, sign-in and one request per service through the
console, then removes its containers and volume.

`check-publication.mjs` looks for key formats, non-empty example secrets
and forbidden files (archives, databases, data exports) among the files
that would be published; numbered SQL migrations are allowed. It never
prints secret values. `.env` files, keys and data are excluded by
`.gitignore`; that does not remove anything committed earlier, so revoke a
token that was ever pushed.

Known limitations of the deployment are listed in
[deploy/README.md](deploy/README.md#known-limitations).

## Documentation

| Topic | Where |
|---|---|
| Backend services, contracts for operations | [backend/README.md](backend/README.md), [backend/docs/contracts.md](backend/docs/contracts.md) |
| Receipt OCR function | [backend/functions/receipt-ocr/README.md](backend/functions/receipt-ocr/README.md) |
| Console | [frontend/README.md](frontend/README.md) |
| Terraform, network, IAM | [terraform/README.md](terraform/README.md), [docs/cloud-architecture.md](docs/cloud-architecture.md), [docs/iam-matrix.md](docs/iam-matrix.md) |
| Containers, Kubernetes, CI/CD, observability | [deploy/README.md](deploy/README.md) |
| FinOps and Budget Alert | [docs/finops.md](docs/finops.md), [docs/budget-alert.md](docs/budget-alert.md) |
| AI usage declaration | [docs/ai-usage-declaration.md](docs/ai-usage-declaration.md) |

## Team and areas

| Role | Owner | Area |
|---|---|---|
| Cloud Architect & IaC Engineer | AlmasOlz | `terraform/`, cloud resources, FinOps |
| Backend & Serverless Developer | whiteRR | `backend/` (services and function), `frontend/` app code, API contracts |
| DevOps & SRE Engineer | IliasGalikhanov | Dockerfiles and Compose, `deploy/`, `.github/workflows/`, load tests, this README |

Changes in another member's area go through its owner, see
[CONTRIBUTING.md](CONTRIBUTING.md). Source code is under the [MIT license](LICENSE);
third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
