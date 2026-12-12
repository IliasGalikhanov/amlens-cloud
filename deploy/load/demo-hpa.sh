#!/usr/bin/env bash
# Prints the HPA state every 10 s during load-test.js: current CPU vs the
# 60 % target and the replica count of each service (2 -> 5 -> 2).
# Every sample is also appended to a CSV file for the report (replicas
# before/after and a CPU/replicas graph):
#
#   deploy/load/demo-hpa.sh                 # writes hpa-<date>-<time>.csv
#   CSV=run1.csv deploy/load/demo-hpa.sh
#   INTERVAL=5 deploy/load/demo-hpa.sh
#
# CSV columns: time,hpa,cpu_percent,target_percent,replicas,desired_replicas
set -euo pipefail
NS="${NS:-antifraud}"
INTERVAL="${INTERVAL:-10}"
CSV="${CSV:-hpa-$(date +%Y%m%d-%H%M%S).csv}"
[ -s "$CSV" ] || echo "time,hpa,cpu_percent,target_percent,replicas,desired_replicas" >"$CSV"
fields='{range .items[*]}{.metadata.name},{.status.currentMetrics[0].resource.current.averageUtilization},{.spec.metrics[0].resource.target.averageUtilization},{.status.currentReplicas},{.status.desiredReplicas}{"\n"}{end}'
while true; do
  now="$(date +%FT%T%z)"
  rows="$(kubectl -n "$NS" get hpa -o jsonpath="$fields")"
  [ -z "$rows" ] || printf '%s\n' "$rows" | sed "s/^/$now,/" >>"$CSV"
  clear || true
  echo "$now  (recording to $CSV)"
  kubectl -n "$NS" get hpa
  echo
  kubectl -n "$NS" top pods 2>/dev/null || echo "(kubectl top needs metrics-server, it is preinstalled in Managed K8s)"
  echo
  kubectl -n "$NS" get pods -o wide --sort-by=.metadata.creationTimestamp | tail -n 16
  sleep "$INTERVAL"
done
