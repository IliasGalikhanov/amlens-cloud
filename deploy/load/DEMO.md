# Live demo: Failover and Load test (HPA)

Checklist for the defense (TZ section 4). Three terminals and the
Yandex Monitoring dashboard `antifraud-overview` open in the browser.

## 0. Before the demo (5 minutes earlier)

```sh
kubectl -n antifraud get deploy,hpa,pdb      # 3 deployments, HPA 2/5, PDB minAvailable 1
kubectl -n antifraud get pods -o wide        # 2 pods per service, Running, READY 1/1
curl -s https://api.<domain>/api/v1/auth/login -d '{"email":"...","password":"..."}' | head -c 80

export BASE_URL=https://api.<domain> ADMIN_EMAIL=admin@bank.kz ADMIN_PASSWORD='...'
```

Install k6: https://grafana.com/docs/k6/latest/set-up/install-k6/
(Windows: `winget install k6`).

## 1. Failover: delete a pod (about 3 minutes)

| Terminal | Command |
|---|---|
| 1 | `k6 run deploy/load/failover-test.js` (20 transactions/s for 3 min) |
| 2 | `kubectl -n antifraud get pods -w` |
| 3 | after ~30 s: `deploy/load/demo-failover.sh transactions-service` |

What to say and show:

1. Terminal 2: the deleted pod goes `Terminating`, a new one appears
   `ContainerCreating` -> `Running`, then `READY 1/1`.
2. Why users see nothing: the second replica keeps serving; the pod gets
   SIGTERM only after the 5 s `preStop` pause, finishes in-flight requests
   (`SHUTDOWN_TIMEOUT` 10 s); readiness `/readyz` lets traffic in only when
   the new pod is ready; transactions-service retries calls to other
   services on 502/503/504.
3. Terminal 1 at the end: `http_req_failed 0.00%`, all checks green.
4. Cloud Logging: `json_payload.msg = "shutting down"` shows the graceful stop.

Optional, database failover (Managed PostgreSQL, master + replica):

```sh
yc managed-postgresql cluster list-hosts <cluster-name>          # who is MASTER
yc managed-postgresql cluster start-failover <cluster-name>      # switch master
```

Requests fail for a few seconds while the master moves, `/readyz` turns
red, pods are not restarted (liveness checks only the process), then the
pool reconnects through the `c-<id>.rw` host. Check before the defense
that the cluster uses synchronous replication (Almas): then no committed
transaction is lost.

## 2. Load test with HPA (about 8 minutes)

| Terminal | Command |
|---|---|
| 1 | `k6 run --out csv=k6.csv --summary-export=k6-summary.json deploy/load/load-test.js` (0 -> 60 virtual users, 8 min) |
| 2 | `deploy/load/demo-hpa.sh` (HPA and pods every 10 s, also written to `hpa-<date>-<time>.csv`) |
| Browser | dashboard: RPS, pod CPU vs 60 %, node CPU |

What to show:

1. `kubectl get hpa`: `TARGETS` grows above `60%`, `REPLICAS` goes 2 -> 3 -> 5.
2. New pods appear and become READY; the PDB and topology spread keep
   them on different nodes where possible.
3. Dashboard: RPS spike, pod CPU line crosses 60 % and drops once there
   are more pods; no 5xx.
4. k6 summary: `http_req_failed < 1 %`, `p(95)` of `create_transaction`
   under 1 s (thresholds are green).
5. After the test HPA scales down slowly (2 min stabilization) back to 2.

For the report: `hpa-*.csv` gives replicas before/after and CPU against
the 60 % target over time; `k6.csv` (metric `http_reqs`, grouped by second)
gives the load graph, `k6-summary.json` the final p95 and error rate. The
CSV files are ignored by Git; attach graphs, not the raw files.

Tuning: `-e PEAK_VUS=100` for more load, `-e THINK_TIME=0` for maximum RPS.
Measured locally (docker compose, 1 replica each): 20 VUs gave ~190 RPS,
p95 10 ms, transactions-service used ~250m CPU, i.e. well above 60 % of
its 100m request, so the HPA does react on the cluster.

## 3. Alerts (if time allows)

During the load test with `PEAK_VUS=150`, node CPU can pass 80 % for
3 minutes and the `antifraud-node-cpu-high` alert fires (e-mail).
Show the alert history in Monitoring -> Alerts.
