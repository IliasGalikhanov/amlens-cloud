#!/usr/bin/env bash
# Ships the logs of the antifraud pods to Monium Logs with Fluent Bit.
#
# Needs: yc and kubectl pointed at the cluster, and the outputs of
# deploy/monitoring/terraform:
#
#   MONIUM_PROJECT=$(terraform -chdir=deploy/monitoring/terraform output -raw monium_project) \
#   SA_ID=$(terraform -chdir=deploy/monitoring/terraform output -raw fluent_bit_service_account_id) \
#   deploy/monitoring/logging/install-fluent-bit.sh
#
# The first run creates an API key that can only write logs. It goes straight
# into a Kubernetes Secret and is not printed or saved. Later runs keep it;
# NEW_KEY=1 makes a new one (then delete the old key: yc iam api-key list).
set -euo pipefail

: "${MONIUM_PROJECT:?set MONIUM_PROJECT (folder__<folder id>)}"
: "${SA_ID:?set SA_ID}"
NAMESPACE=logging
here="$(cd "$(dirname "$0")" && pwd)"

kubectl apply -f "$here/fluent-bit/namespace.yaml"

if [ -n "${NEW_KEY:-}" ] || ! kubectl -n "$NAMESPACE" get secret monium-writer >/dev/null 2>&1; then
  api_key="$(yc iam api-key create --service-account-id "$SA_ID" \
    --scopes yc.monium.logs.write --description "Fluent Bit" --format json |
    sed -n 's/^ *"secret": *"\([^"]*\)".*/\1/p')"
  [ -n "$api_key" ] || { echo "yc did not return an API key" >&2; exit 1; }
  # The key goes through stdin: arguments are visible in the process list.
  kubectl apply -f - >/dev/null <<YAML
apiVersion: v1
kind: Secret
metadata:
  name: monium-writer
  namespace: $NAMESPACE
stringData:
  project: "$MONIUM_PROJECT"
  api-key: "$api_key"
YAML
  unset api_key
fi

kubectl apply -k "$here/fluent-bit"
[ -z "${NEW_KEY:-}" ] || kubectl -n "$NAMESPACE" rollout restart daemonset/fluent-bit
kubectl -n "$NAMESPACE" rollout status daemonset/fluent-bit --timeout=120s
echo "Done. In about a minute: https://monium.yandex.cloud/projects/$MONIUM_PROJECT/logs, service = antifraud"
