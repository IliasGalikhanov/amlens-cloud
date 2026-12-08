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
