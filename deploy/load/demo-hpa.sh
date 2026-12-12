#!/usr/bin/env bash
# Prints the HPA state every 10 s during load-test.js: current CPU vs the
# 60 % target and the replica count of each service (2 -> 5 -> 2).
#
#   deploy/load/demo-hpa.sh
set -euo pipefail
NS="${NS:-antifraud}"
while true; do
  clear || true
  date +%T
  kubectl -n "$NS" get hpa
  echo
  kubectl -n "$NS" top pods 2>/dev/null || echo "(kubectl top needs metrics-server, it is preinstalled in Managed K8s)"
  echo
  kubectl -n "$NS" get pods -o wide --sort-by=.metadata.creationTimestamp | tail -n 16
  sleep 10
done
