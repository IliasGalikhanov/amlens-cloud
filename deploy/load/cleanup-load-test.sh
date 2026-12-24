#!/usr/bin/env bash
# Removes what the k6 scenarios leave in the database: the "Load Test N"
# accounts, their transactions and scoring evaluations. Other data stays.
# The load sends most operations to review, so the console queue is full of
# them until this runs.
#
#   deploy/load/cleanup-load-test.sh          # only counts the rows
#   deploy/load/cleanup-load-test.sh --yes    # deletes them, cannot be undone
#
# PostgreSQL is private, so psql runs in a short-lived pod that reads the
# connection strings from the antifraud-secrets Secret.
set -euo pipefail
NS="${NS:-antifraud}"
JOB="cleanup-load-test"
MODE="count"
[ "${1:-}" = "--yes" ] && MODE="delete"

kubectl -n "$NS" delete job "$JOB" --ignore-not-found --wait >/dev/null
kubectl -n "$NS" create -f - <<YAML
apiVersion: batch/v1
kind: Job
metadata:
  name: ${JOB}
spec:
  backoffLimit: 0
  activeDeadlineSeconds: 600
  template:
    spec:
      restartPolicy: Never
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 70
        seccompProfile: { type: RuntimeDefault }
      volumes:   # CA of Managed PostgreSQL, the connection strings point to it
        - name: pg-root
          configMap: { name: pg-root, optional: true }
      containers:
        - name: psql
          image: postgres:17-alpine
          volumeMounts:
            - { name: pg-root, mountPath: /etc/ssl/yandex, readOnly: true }
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: ["ALL"] }
          resources:
            requests: { cpu: 50m, memory: 64Mi }
            limits: { cpu: 500m, memory: 128Mi }
          env:
            - { name: MODE, value: "${MODE}" }
            - { name: ACCOUNTS_DB, valueFrom: { secretKeyRef: { name: antifraud-secrets, key: ACCOUNTS_DATABASE_URL } } }
            - { name: TRANSACTIONS_DB, valueFrom: { secretKeyRef: { name: antifraud-secrets, key: TRANSACTIONS_DATABASE_URL } } }
            - { name: SCORING_DB, valueFrom: { secretKeyRef: { name: antifraud-secrets, key: SCORING_DATABASE_URL } } }
          command: ["/bin/sh", "-euc"]
          args:
            - |
              # Accounts go last: if a step fails, the next run still finds them.
              who="holder_name ~ '^Load Test [0-9]+\$'"
              ids=\$(psql "\$ACCOUNTS_DB" -v ON_ERROR_STOP=1 -Atc "SELECT coalesce(string_agg(quote_literal(id), ','), '') FROM accounts.accounts WHERE \$who")
              if [ -z "\$ids" ]; then echo "nothing to clean"; exit 0; fi
              if [ "\$MODE" = delete ]; then act="DELETE"; else act="SELECT count(*)"; fi
              echo "transactions:"; echo "\$act FROM transactions.transactions WHERE account_id IN (\$ids)" | psql "\$TRANSACTIONS_DB" -v ON_ERROR_STOP=1 -At
              echo "evaluations:";  echo "\$act FROM scoring.evaluations WHERE account_id IN (\$ids)" | psql "\$SCORING_DB" -v ON_ERROR_STOP=1 -At
              echo "accounts:";     echo "\$act FROM accounts.accounts WHERE \$who" | psql "\$ACCOUNTS_DB" -v ON_ERROR_STOP=1 -At
              echo "done: \$MODE"
YAML

for _ in $(seq 1 120); do
  state="$(kubectl -n "$NS" get job "$JOB" -o jsonpath='{.status.succeeded}/{.status.failed}')"
  [ "$state" = "/" ] || break
  sleep 3
done
kubectl -n "$NS" logs "job/$JOB"
kubectl -n "$NS" delete job "$JOB" --wait=false >/dev/null
[ "${state%%/*}" = "1" ] || { echo "cleanup failed" >&2; exit 1; }
