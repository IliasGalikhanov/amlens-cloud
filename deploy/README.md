# Deployment: containers, Kubernetes, CI/CD, observability

DevOps/SRE part (role 3) of the FinTech anti-fraud project. Everything here
is new files only; the application code is in `backend/` (role 2) and the
cloud infrastructure in `terraform/` (role 1).

```
deploy/
  docker/        Dockerfile for the 3 Go services, local compose stack, smoke test
  Caddyfile      console web server (frontend/Dockerfile), routes API requests to three services
  k8s/           Kubernetes manifests (kustomize): Deployments, Services, HPA, PDB, frontend NodePort
  monitoring/    Terraform: Monium dashboard; alert specs; Fluent Bit -> Monium Logs; Prometheus
  load/          k6 load and failover tests, demo scripts, DEMO.md runbook
.github/workflows/deploy.yml   CI/CD: Test & Lint -> Build & Push -> Deploy
```

| TZ requirement | Where |
|---|---|
| Multi-stage Dockerfile, images in Container Registry | `docker/Dockerfile`, `deploy.yml` stage 2 |
| Deployment with requests/limits, liveness/readiness | `k8s/<service>/deployment.yaml` |
| Service, ConfigMap, Secret (no plain passwords in git) | `k8s/<service>/service.yaml`, `k8s/configmap.yaml`, `k8s/secret.example.yaml` |
| HPA 2 -> 5 pods at CPU > 60 % | `k8s/<service>/hpa.yaml` |
| Terraform ALB with Certificate Manager TLS and Caddy target | `../terraform/modules/edge`, `k8s/frontend/service.yaml` |
| CI/CD, 3 stages, Rolling Update without downtime | `.github/workflows/deploy.yml`, `maxUnavailable: 0` |
| Dashboard + 2 alerts, central logs (Monium) | `monitoring/` |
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
`deploy/Caddyfile` routes `/api/v1/*` by prefix to
`ACCOUNTS_UPSTREAM`, `TRANSACTIONS_UPSTREAM` and `SCORING_UPSTREAM`
(default: the in-cluster Service names, port 8080), so the same image works
in Kubernetes and in the local stack.

## Kubernetes

`deploy/k8s` is a kustomize base for namespace `antifraud`:

| Object | Settings |
|---|---|
| Deployment x3 | RollingUpdate `maxUnavailable: 0`, `maxSurge: 1`; requests 100m/128Mi, limits 500m/256Mi; startup + liveness `GET /healthz`, readiness `GET /readyz`; `preStop` sleep 15 s, `terminationGracePeriodSeconds: 30`; non-root, read-only FS, all capabilities dropped; spread over nodes and zones |
| Service x3 | `ClusterIP` with in-cluster DNS `http://<name>-service:8080` |
| HPA x3 | 2-5 replicas, CPU 60 % of requests, fast scale-up, 2 min scale-down window |
| PDB x3 | `minAvailable: 1` |
| ConfigMap | non-secret settings from `backend/docs/contracts.md` |
| Secret | created by hand or CI from `secret.example.yaml`; never committed |
| Public entry point | The Terraform ALB sends HTTPS traffic to Caddy. Caddy routes accounts, transactions (including receipts) and scoring requests to their ClusterIP services. |
| Console (frontend) | Deployment + NodePort 30084 + HPA 2-3 + PDB; Caddy from `frontend/Dockerfile`, read-only FS with emptyDir for `/data`, `/config`, `/tmp` |

### Bootstrap and attach the console

Use the dev Terraform outputs to set `FOLDER_ID`, `CLUSTER_ID`, `GWIN_SA_ID` and `TARGET_GROUP_ID` from `kubernetes.folder_id`, `kubernetes.cluster_id`, `accounts.gwin` and `edge.target_group_id`. Set `edge` in the environment, with an approved domain, TLS and ingress CIDRs. On a host with private cluster access, install Gwin with Workload Identity. The `gwin` namespace and service account name match the Terraform federation subject. [Gwin installation](https://yandex.cloud/en/docs/application-load-balancer/tools/gwin/quickstart)

```sh
yc managed-kubernetes cluster get-credentials --id "$CLUSTER_ID" --internal
helm upgrade --install gwin oci://cr.yandex/yc-marketplace/yandex-cloud/gwin/charts/gwin-chart \
  --version v1.14.0 --namespace gwin --create-namespace \
  --set controller.names.serviceAccount=gwin --set controller.folderId="$FOLDER_ID" \
  --set controller.ycServiceAccount.workloadIdentityFederation.serviceAccountID="$GWIN_SA_ID"
```

Create the namespace and provision `antifraud-secrets` from the approved secret store. Replace the Registry ID placeholder in `k8s/kustomization.yaml`. Apply the workloads and attach the existing ALB target group to the frontend Service.

```sh
kubectl apply -k deploy/k8s
kubectl -n antifraud annotate service frontend --overwrite \
  gwin.yandex.cloud/attach.targetGroup.id="$TARGET_GROUP_ID"
kubectl -n antifraud get pods,hpa,service
```

Verify healthy target IPs on TCP 30084 and HTTPS `/healthz` on the Terraform ALB hostname. For an environment with a previous Ingress, retire the old resource after the Terraform ALB serves traffic. [Gwin Service attachment](https://yandex.cloud/en/docs/application-load-balancer/tools/gwin/gwin-alb-attachment)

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
terraform init && terraform apply                # dashboard, Fluent Bit service account
cd -
MONIUM_PROJECT=$(terraform -chdir=deploy/monitoring/terraform output -raw monium_project) \
SA_ID=$(terraform -chdir=deploy/monitoring/terraform output -raw fluent_bit_service_account_id) \
  deploy/monitoring/logging/install-fluent-bit.sh
```

Yandex Cloud closed Monitoring and Cloud Logging on 1 December 2026. Metrics,
dashboards, alerts and logs are now in [Monium](https://monium.yandex.cloud),
project `folder__<folder id>`.

- Dashboard `antifraud-overview`: node CPU/RAM, ALB RPS by code and 5xx %,
  pod CPU vs the HPA target, pod memory, PostgreSQL connections, CPU and
  replication lag. Only built-in Yandex Cloud metrics, no agent.
- Alerts (the Terraform provider has no alert resource, create them in Monium,
  steps in [monitoring/alerts/README.md](monitoring/alerts/README.md)):
  `monitoring/alerts/node-cpu-high.yaml` (node CPU > 80 % for 3 min) and
  `monitoring/alerts/http-5xx-rate.yaml` (5xx > 1 % for 5 min).
- Logs: Fluent Bit (DaemonSet, namespace `logging`) -> Monium Logs,
  `service="antifraud"`; queries for the screenshots (`level=ERROR`, one
  `request_id` across services) are in `monitoring/logging/queries.md`.

- Prometheus, Grafana and the admin screen `/monitoring` in the console:
  [monitoring/prometheus/README.md](monitoring/prometheus/README.md).

## Live demo

Failover (`kubectl delete pod`, Managed PostgreSQL master switch) and the
k6 load test with HPA: step-by-step in [load/DEMO.md](load/DEMO.md).

## What is needed from Almas (role 1, Terraform)

| # | Need | Used in | Why |
|---|---|---|---|
| A1 | Container Registry ID (`terraform output registry`) | `k8s/kustomization.yaml`, variable `YC_REGISTRY_ID` | image addresses |
| A2 | Cluster ID and folder ID (`terraform output kubernetes`) | variables `K8S_CLUSTER_ID`, `YC_FOLDER_ID`, `monitoring/terraform.tfvars` | deploy, dashboard |
| A3 | Dedicated self-hosted deploy runner inside the VPC, with its CIDR in `trusted_admin_cidrs` | `DEPLOY_RUNNER`, `K8S_ENDPOINT=internal` | private Kubernetes API access |
| A4 | Terraform grants the `ci` account registry push, folder discovery and `k8s.cluster-api.editor` on the environment cluster | `deploy.yml` stages 2-3 | publish images and update deployments |
| A5 | Authorized key of the CI service account, put into GitHub secret `YC_CI_SA_KEY_JSON` | `deploy.yml` | no personal keys |
| A6 | Terraform ALB and Gwin target group attachment on the Caddy Service | `k8s/frontend/service.yaml`, `terraform output -json edge` | a single HTTPS entry point |
| A7 | Edge domain, client CIDRs and issued certificate or authoritative DNS zone | Terraform `edge` input | public DNS, TLS and ingress policy |
| A8 | Terraform opens Caddy NodePort 30084 from the ALB subnets | ALB health check `/healthz` | route to ready console pods |
| A9 | `amlens` database and master FQDN from `terraform output -json postgresql`. Provision `accounts_svc`, `transactions_svc` and `scoring_svc` with connect and schema creation rights. | Secret keys `*_DATABASE_URL` | each service owns its schema |
| A10 | Bucket names from `terraform output -json buckets` and a static key for `accounts["upload-signer"]` | ConfigMap `RECEIPTS_BUCKET`, Secret `S3_*` | receipt upload links |
| A11 | The dev example uses two workers with 2 vCPU and 4 GiB each. Confirm allocatable headroom during the rehearsal. | node group | allow HPA to place additional replicas |
| A12 | IDs for the dashboard: PostgreSQL cluster ID, ALB ID | `monitoring/terraform.tfvars` | dashboard queries |

## What is needed from whiteRR (role 2, backend)

| # | Need | Why |
|---|---|---|
| W1 | Keep `backend/docs/contracts.md` in step: port 8080, `/healthz`, `/readyz`, `/metrics`, variable names | manifests and ConfigMap are built from it |
| W2 | Set `receipts.extra_environment.TRANSACTIONS_URL` to the Terraform ALB HTTPS origin and use the same Lockbox JWT version for the function and `antifraud-secrets`. Enable function execution logs on an eligible dev account. | receipt callbacks and ERROR logs |
| W3 | Done on the DevOps side: the monolith `ci.yml`, root `compose*.yaml` and `scripts/smoke-compose.mjs` were removed; checks moved to `deploy.yml`, local stack and smoke test are in `deploy/docker/`. This supersedes whiteRR's planned `fix/ci-backend-compose`; that branch is no longer needed for this item | `main` stays green |
| W4 | If `sslmode=verify-full` is wanted: read the Yandex root CA from a mounted file (`sslrootcert=/etc/ssl/yandex/root.crt`); the manifests can mount it from a ConfigMap | the template uses `sslmode=require` |
| W5 | Login for the load test: an admin account (bootstrap admin from the Secret) | k6 `ADMIN_EMAIL` / `ADMIN_PASSWORD` |

## Known limitations

- Manifests are schema-checked (kubeconform, K8s 1.33) and the images were
  run with PostgreSQL in docker compose, but nothing has been applied to the
  real cluster yet: the cloud side (items A1-A12) is not ready.
- The Monium dashboard uses only built-in metrics. The services' own
  Prometheus metrics (`/metrics`) are collected by `monitoring/prometheus`, which
  keeps two days of history without a persistent disk.
- No NetworkPolicy in namespace `antifraud` yet (Calico is enabled in the cluster). A default-deny
  policy with exceptions for the ALB, the service calls and PostgreSQL is
  the next hardening step.
- Monium alerts are created in the web interface from the YAML specs,
  because the Terraform provider has no alert resource.
