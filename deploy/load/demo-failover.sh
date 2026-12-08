#!/usr/bin/env bash
# Failover demo: delete one pod of a service while failover-test.js runs
# in another terminal. Kubernetes starts a replacement, the Service sends
# traffic to the remaining ready pod, k6 shows no failed requests.
#
#   deploy/load/demo-failover.sh [service]     # default: transactions-service
set -euo pipefail
NS="${NS:-antifraud}"
SVC="${1:-transactions-service}"
SEL="app.kubernetes.io/name=${SVC}"

echo "== Pods of ${SVC} before"
kubectl -n "$NS" get pods -l "$SEL" -o wide

victim="$(kubectl -n "$NS" get pods -l "$SEL" -o jsonpath='{.items[0].metadata.name}')"
echo "== Deleting ${victim} at $(date +%T)"
kubectl -n "$NS" delete pod "$victim" --wait=false

echo "== Waiting for the Deployment to be fully available again"
start=$(date +%s)
kubectl -n "$NS" rollout status "deployment/${SVC}" --timeout=120s
kubectl -n "$NS" wait --for=condition=Available "deployment/${SVC}" --timeout=120s
echo "== Recovered in $(( $(date +%s) - start )) s"

echo "== Pods of ${SVC} after (new pod has a small AGE)"
kubectl -n "$NS" get pods -l "$SEL" -o wide
kubectl -n "$NS" get events --field-selector "involvedObject.kind=Pod" --sort-by=.lastTimestamp | tail -n 8
