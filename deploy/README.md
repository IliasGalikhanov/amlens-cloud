# Deployment: containers, Kubernetes, CI/CD, observability

DevOps/SRE part (role 3) of the FinTech anti-fraud project. Everything here
is new files only; the application code is in `backend/` (role 2) and the
cloud infrastructure in `terraform/` (role 1).

```
deploy/
  docker/        Dockerfile for the 3 Go services, local compose smoke stack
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

Local smoke test of all three images with PostgreSQL:

```sh
docker compose -f deploy/docker/compose.yaml up --build -d
curl localhost:8081/readyz   # accounts; 8082 transactions, 8083 scoring
```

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
| Ingress | ALB, TLS `yc-certmgr-cert-id-<id>`, only `/api/v1/...` is public (`/metrics` stays inside) |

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
