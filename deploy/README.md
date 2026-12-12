# Deployment: containers, Kubernetes, CI/CD, observability

DevOps/SRE part (role 3) of the FinTech anti-fraud project. Everything here
is new files only; the application code is in `backend/` (role 2) and the
cloud infrastructure in `terraform/` (role 1).

```
deploy/
  docker/        Dockerfile for the 3 Go services, local compose stack, smoke test
  Caddyfile      console web server (frontend/Dockerfile), same API routing as the Ingress
  k8s/           Kubernetes manifests (kustomize): Deployments, Services, HPA, PDB, Ingress
  monitoring/    Terraform: Monitoring dashboard, Cloud Logging group; alert specs; Fluent Bit
  load/          k6 load and failover tests, demo scripts, DEMO.md runbook
.github/workflows/deploy.yml   CI/CD: Test & Lint -> Build & Push -> Deploy
```

| TZ requirement | Where |
|---|---|
| Multi-stage Dockerfile, images in Container Registry | `docker/Dockerfile`, `deploy.yml` stage 2 |
| Deployment with requests/limits, liveness/readiness | `k8s/<service>/deployment.yaml` |
| Service, ConfigMap, Secret (no plain passwords in git) | `k8s/<service>/service.yaml`, `k8s/configmap.yaml`, `k8s/secret.example.yaml` |
| HPA 2 -> 5 pods at CPU > 60 % | `k8s/<service>/hpa.yaml` |
| Ingress through ALB with a Certificate Manager TLS certificate | `k8s/ingress.yaml` |
| CI/CD, 3 stages, Rolling Update without downtime | `.github/workflows/deploy.yml`, `maxUnavailable: 0` |
| Monitoring dashboard + 2 alerts, Cloud Logging | `monitoring/` |
| Failover and load test (k6) | `load/`, `load/DEMO.md` |

## Images

One Dockerfile builds every service; the build context is the repository root.

```sh
docker build -f deploy/docker/Dockerfile --build-arg SERVICE=transactions \
  -t cr.yandex/<registry-id>/transactions-service:$(git rev-parse HEAD) .
```

- Stage 1 `golang:1.25-alpine`: static binary, `CGO_ENABLED=0`, `-trimpath -s -w`,
  Go module cache layer reused until `go.mod`/`go.sum` change.
- Stage 2 `gcr.io/distroless/static-debian12:nonroot`: no shell or package
  manager, UID 65532, image about 25 MB, works with a read-only root file system.
- `docker/Dockerfile.dockerignore` overrides the root `.dockerignore` for this
  build: it sends only `backend/` and keeps the SQL migrations (the root file
  drops `**/*.sql`).

Local stack: the three images, PostgreSQL and the console:

```sh
docker compose -f deploy/docker/compose.yaml up --build -d
curl localhost:8081/readyz   # accounts; 8082 transactions, 8083 scoring
# console: http://localhost:8080, admin@bank.kz / change-me-please (dev only)
node deploy/docker/smoke.mjs # automated: build, start, check, remove
```

The console image (`frontend/Dockerfile`) serves the React build with Caddy.
`deploy/Caddyfile` routes `/api/v1/*` by the same prefixes as the Ingress to
`ACCOUNTS_UPSTREAM`, `TRANSACTIONS_UPSTREAM` and `SCORING_UPSTREAM`
(default: the in-cluster Service names, port 8080), so the same image works
in Kubernetes and in the local stack.

## Kubernetes

`deploy/k8s` is a kustomize base for namespace `antifraud`:

| Object | Settings |
|---|---|
| Deployment x3 | RollingUpdate `maxUnavailable: 0`, `maxSurge: 1`; requests 100m/128Mi, limits 500m/256Mi; startup + liveness `GET /healthz`, readiness `GET /readyz`; `preStop` sleep 5 s, `terminationGracePeriodSeconds: 20`; non-root, read-only FS, all capabilities dropped; spread over nodes and zones |
| Service x3 | `NodePort` 30081/30082/30083 (required by the ALB Ingress controller), in-cluster DNS `http://<name>-service:8080` |
| HPA x3 | 2-5 replicas, CPU 60 % of requests, fast scale-up, 2 min scale-down window |
| PDB x3 | `minAvailable: 1` |
| ConfigMap | non-secret settings from `backend/docs/contracts.md` |
| Secret | created by hand or CI from `secret.example.yaml`; never committed |
| Ingress | ALB, TLS `yc-certmgr-cert-id-<id>`; `/api/v1/{auth,users,accounts}` -> accounts, `/api/v1/{transactions,receipts,stats}` -> transactions, `/api/v1/{rules,policy,evaluations}` -> scoring, `/` -> console; `/metrics` stays inside |
| Console (frontend) | Deployment + NodePort 30084 + HPA 2-3 + PDB; Caddy from `frontend/Dockerfile`, read-only FS with emptyDir for `/data`, `/config`, `/tmp` |

First deployment (once, by an operator with cluster access):

```sh
yc managed-kubernetes cluster get-credentials --id <cluster-id> --internal
kubectl apply -f deploy/k8s/namespace.yaml
kubectl -n antifraud create secret generic antifraud-secrets ...   # see k8s/secret.example.yaml
# replace PARAM_* in k8s/ingress.yaml and the registry ID in k8s/kustomization.yaml
kubectl apply -k deploy/k8s
kubectl -n antifraud get pods,hpa,ingress
```

After that every push to `main` updates the images through CI.

## CI/CD

`.github/workflows/deploy.yml` is the only workflow (the AMLens monolith
`ci.yml` was removed; its checks moved into stage 1):

| Stage | When | What |
|---|---|---|
| 1. Test & Lint | every push and PR | `go vet`, `go test -race` (services and `receipt-ocr`), ZIP of `receipt-ocr` as an artifact, console `npm test` + build, publication check, `terraform fmt -check` + `validate` for `terraform/environments/{dev,prod}` and `deploy/monitoring/terraform`, hadolint (both Dockerfiles), kubeconform; job `smoke`: `deploy/docker/smoke.mjs` |
| 2. Build & Push | push to `main`, after `test` and `smoke` | 3 service images + `frontend` -> `cr.yandex/<registry-id>/<image>:${{ github.sha }}` (+ `latest`) |
| 3. Deploy | after stage 2 | `kubectl set image` for each Deployment, `kubectl rollout status`, automatic `rollout undo` on failure |

Stages 2 and 3 start only when the variable `YC_REGISTRY_ID` exists, so
`main` stays green until the cloud is ready.

GitHub settings -> Secrets and variables -> Actions:

| Name | Kind | Value |
|---|---|---|
| `YC_CI_SA_KEY_JSON` | secret | authorized key (JSON) of the CI service account: `yc iam key create --service-account-id <ci-sa-id> -o key.json` |
| `YC_REGISTRY_ID` | variable | `terraform output -json registry` -> ID |
| `YC_FOLDER_ID` | variable | folder of the environment |
| `K8S_CLUSTER_ID` | variable | `terraform output -json kubernetes` -> cluster_id |
| `K8S_ENDPOINT` | variable, optional | `internal` (default) or `external` |
| `DEPLOY_RUNNER` | variable, optional | runner label for stage 3, e.g. `self-hosted` (the cluster API is private) |
| `K8S_NAMESPACE` | variable, optional | default `antifraud` |

Create a GitHub environment `production` (Settings -> Environments) to see
deployments and, if wanted, require a manual approval.

## Monitoring and logging

```sh
cd deploy/monitoring/terraform
cp terraform.tfvars.example terraform.tfvars    # IDs from the main stack outputs
terraform init && terraform apply                # dashboard, log group, Fluent Bit SA
cd - && LOG_GROUP_ID=... SA_ID=... K8S_CLUSTER_ID=... deploy/monitoring/logging/install-fluent-bit.sh
```

- Dashboard `antifraud-overview`: node CPU/RAM, ALB RPS by code and 5xx %,
  pod CPU vs the HPA target, pod memory, PostgreSQL connections, CPU and
  replication lag. Only built-in Yandex Cloud metrics, no agent.
- Alerts (the Terraform provider has no alert resource, create them in
  Monitoring -> Alerts from these files, notification channel = team e-mail):
  `monitoring/alerts/node-cpu-high.yaml` (node CPU > 80 % for 3 min) and
  `monitoring/alerts/http-5xx-rate.yaml` (5xx > 1 % for 5 min).
- Logs: Fluent Bit -> log group `antifraud-pods`; queries for the
  screenshots (`level = "ERROR"`, one `request_id` across services) are in
  `monitoring/logging/queries.md`.

## Live demo

Failover (`kubectl delete pod`, Managed PostgreSQL master switch) and the
k6 load test with HPA: step-by-step in [load/DEMO.md](load/DEMO.md).

## What is needed from Almas (role 1, Terraform)

| # | Need | Used in | Why |
|---|---|---|---|
| A1 | Container Registry ID (`terraform output registry`) | `k8s/kustomization.yaml`, variable `YC_REGISTRY_ID` | image addresses |
| A2 | Cluster ID and folder ID (`terraform output kubernetes`) | variables `K8S_CLUSTER_ID`, `YC_FOLDER_ID`, `monitoring/terraform.tfvars` | deploy, dashboard |
| A3 | Access to the private Kubernetes API from CI: a self-hosted runner inside the VPC (its CIDR in `trusted_admin_cidrs`) **or** a public master endpoint limited to GitHub runner IPs for the demo | `deploy.yml` stage 3 | `master.public_ip = false` now; GitHub-hosted runners cannot reach it |
| A4 | CI service account (`ci`) roles: keep `container-registry.images.pusher` on the registry, add `k8s.cluster-api.editor` (or `k8s.editor`) on the folder, or a namespace RoleBinding for it | `deploy.yml` stages 2-3 | it has only `k8s.viewer` now, which cannot `set image` |
| A5 | Authorized key of the CI service account, put into GitHub secret `YC_CI_SA_KEY_JSON` | `deploy.yml` | no personal keys |
| A6 | Ingress decision: install the **ALB Ingress controller** (Marketplace chart, its SA needs `alb.editor`, `vpc.publicAdmin`, `certificate-manager.certificates.downloader`, `compute.viewer`) and disable the `edge` module's own ALB, **or** keep the Terraform ALB and route `/api/v1/*` to NodePorts 30081-30083 | `k8s/ingress.yaml` | the current `edge` module targets the old AMLens Caddy (NodePort 30808, health check `/api/health`) |
| A7 | For `ingress.yaml`: ALB subnet IDs, ALB security group ID, reserved public IP, API domain, Certificate Manager certificate ID | `PARAM_*` in `k8s/ingress.yaml` | TLS and placement |
| A8 | Node security group: allow TCP 30081-30084 from the ALB subnets and ALB health checks (`loadbalancer_healthchecks`) | Services | now only `ingress_node_port` (30808) is open |
| A9 | Managed PostgreSQL: database `antifraud`, users `accounts_svc`, `transactions_svc`, `scoring_svc` (each may `CREATE` its schema), the `c-<id>.rw` host; confirm synchronous replication for the failover demo | Secret keys `*_DATABASE_URL` | each service owns its schema |
| A10 | Buckets `raw-uploads` / `processed-data` real names and the static key of `sa-receipts-signer` (`storage.editor` on `raw-uploads`) | ConfigMap `RECEIPTS_BUCKET`, Secret `S3_*` | receipt upload links |
| A11 | Worker capacity for the HPA demo: dev has 1 node of 2 vCPU / 4 GB; 3 services x 5 pods x 100m plus system pods needs node autoscaling (e.g. 1-3) or 2 nodes | node group | otherwise new pods stay `Pending` |
| A12 | IDs for the dashboard: PostgreSQL cluster ID, ALB ID | `monitoring/terraform.tfvars` | dashboard queries |

## What is needed from whiteRR (role 2, backend)

| # | Need | Why |
|---|---|---|
| W1 | Keep `backend/docs/contracts.md` in step: port 8080, `/healthz`, `/readyz`, `/metrics`, variable names | manifests and ConfigMap are built from it |
| W2 | [Receipt function settings](../terraform/modules/receipts/README.md) with the HTTPS API origin, matching JWT issuer, the Lockbox entry and version used for `antifraud-secrets`, and the dead-letter queue ARN | receipt results reach transactions-service |
| W3 | Done on the DevOps side: the monolith `ci.yml`, root `compose*.yaml` and `scripts/smoke-compose.mjs` were removed; checks moved to `deploy.yml`, local stack and smoke test are in `deploy/docker/`. This supersedes whiteRR's planned `fix/ci-backend-compose`; that branch is no longer needed for this item | `main` stays green |
| W4 | If `sslmode=verify-full` is wanted: read the Yandex root CA from a mounted file (`sslrootcert=/etc/ssl/yandex/root.crt`); the manifests can mount it from a ConfigMap | the template uses `sslmode=require` |
| W5 | Login for the load test: an admin account (bootstrap admin from the Secret) | k6 `ADMIN_EMAIL` / `ADMIN_PASSWORD` |

## Known limitations

- Manifests are schema-checked (kubeconform, K8s 1.33) and the images were
  run with PostgreSQL in docker compose, but nothing has been applied to the
  real cluster yet: the cloud side (items A1-A12) is not ready.
- The dashboard uses only built-in Yandex Cloud metrics. The services'
  own Prometheus metrics (`/metrics`: per-route latency, fraud decisions)
  are not shipped yet; next step is Yandex Managed Prometheus with a
  scraping agent in the cluster.
- No NetworkPolicy yet (Calico is enabled in the cluster). A default-deny
  policy with exceptions for the ALB, the service calls and PostgreSQL is
  the next hardening step.
- Yandex Monitoring alerts are created in the console from the YAML specs,
  because the Terraform provider has no alert resource.
