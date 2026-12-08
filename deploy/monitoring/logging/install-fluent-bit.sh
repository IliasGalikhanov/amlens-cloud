#!/usr/bin/env bash
# Ships stdout of every pod to Yandex Cloud Logging with the official
# Fluent Bit plugin (Yandex Cloud Marketplace chart).
#
# Needs: helm >= 3.8, yc, kubectl pointed at the cluster, and the outputs of
# deploy/monitoring/terraform (log group and service account).
#
#   LOG_GROUP_ID=$(terraform -chdir=deploy/monitoring/terraform output -raw log_group_id) \
#   SA_ID=$(terraform -chdir=deploy/monitoring/terraform output -raw fluent_bit_service_account_id) \
#   K8S_CLUSTER_ID=cat... \
#   deploy/monitoring/logging/install-fluent-bit.sh
set -euo pipefail

: "${LOG_GROUP_ID:?set LOG_GROUP_ID}"
: "${SA_ID:?set SA_ID}"
: "${K8S_CLUSTER_ID:?set K8S_CLUSTER_ID}"
CHART_VERSION="${CHART_VERSION:-5.0.0}"
NAMESPACE="${NAMESPACE:-fluent-bit-space}"   # not "default": the plugin misbehaves there

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

# Short-lived authorized key of the log-writer service account; removed on exit.
yc iam key create --service-account-id "$SA_ID" --output "$workdir/sa-key.json" >/dev/null

helm pull oci://cr.yandex/yc-marketplace/yandex-cloud/fluent-bit/charts/fluent-bit \
  --version "$CHART_VERSION" --untar --untardir "$workdir"

helm upgrade --install fluentbit "$workdir/fluent-bit" \
  --namespace "$NAMESPACE" --create-namespace \
  --set loggingGroupId="$LOG_GROUP_ID" \
  --set loggingFilter="$K8S_CLUSTER_ID" \
  --set-file auth.json="$workdir/sa-key.json" \
  --wait

kubectl -n "$NAMESPACE" get pods
echo "Done. Logs appear in Cloud Logging, group $LOG_GROUP_ID, in about a minute."
