# Prometheus and Grafana

Numbers for the admin screen **Мониторинг** (`/monitoring` in the console) and a
Grafana dashboard. This is an addition to the Yandex Monitoring dashboard in
`../terraform`, not a replacement.

```
services /metrics  ┐
kubelet            ├─> Prometheus ─┬─> accounts-service GET /api/v1/monitoring/overview ─> console (admin only)
kube-state-metrics ┘               └─> Grafana (port-forward only)
```

- The browser never talks to Prometheus. The API has a fixed list of queries
  (`backend/services/accounts/internal/monitoring/queries.go`).
- Prometheus has no login: `networkpolicy.yaml` lets only accounts-service and
  Grafana in. Grafana has its own login and is not published to the internet.
- Nothing runs as root or on the host; both service accounts are read-only and
  cannot read Secrets.
- Requests: 110m CPU and about 430 MiB of memory in total.
- If Prometheus is missing or down, the screen says so and the site keeps working.
- History is two days and is lost when the Prometheus pod moves to another node.

## Local

```sh
docker compose -f deploy/docker/compose.yaml -f deploy/docker/compose.monitoring.yaml up --build -d
```

Console http://localhost:8080/monitoring, Grafana http://localhost:3000 (dev-only
logins are in the compose files). There is no cluster locally, so the Kubernetes
part says that it has no data.

## Cluster

Create the Grafana login once. The password is generated on the spot and is not
printed or kept in git:

```sh
kubectl apply -f deploy/monitoring/prometheus/namespace.yaml
kubectl -n monitoring create secret generic grafana-admin \
  --from-literal=username=admin --from-literal=password="$(openssl rand -base64 24)"
kubectl apply -k deploy/k8s
kubectl apply -k deploy/monitoring/prometheus
kubectl -n monitoring rollout status deployment/prometheus
```

Open Grafana:

```sh
kubectl -n monitoring get secret grafana-admin -o jsonpath='{.data.password}' | base64 -d
kubectl -n monitoring port-forward service/grafana 3000
```

## Terraform summary

Terraform has no live metrics. The screen shows the result of the last check:
how many resources each module manages and whether the cloud matches the code.
Run it after `terraform apply`, where Terraform is initialised:

```sh
node scripts/terraform-status.mjs --env dev --plan --out status.json
kubectl -n antifraud create configmap terraform-status --from-file=status.json \
  --dry-run=client -o yaml | kubectl apply -f -
```

The file has module names and counts only, never the state or the plan. Pods pick
up a new version within about a minute.
