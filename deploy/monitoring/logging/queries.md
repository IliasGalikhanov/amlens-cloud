# Monium log queries for the demo

The services write one JSON object per line to stdout. Fluent Bit
(`fluent-bit/`) sends it to Monium: `msg` becomes the message, `level` the
severity, the other fields (`method`, `path`, `status`, `duration_ms`,
`request_id`) become attributes. It adds `app` (the Deployment, for example
`transactions-service`) and `pod`.

Open <https://monium.yandex.cloud>, project `folder__<folder id>`, **Обзор ->
Логи**, and switch the query to text (`</>`). Every query starts with the same
two labels, written as `...` in the table:

```
{project="folder__<folder id>", service="antifraud", level=ERROR}
```

| What to show | Query |
|---|---|
| Only errors (required screenshot) | `{..., level=ERROR}` |
| Errors of one service | `{..., level=ERROR, meta.app="transactions-service"}` |
| Warnings and errors | `{..., level >= WARN}` |
| One request through all services | `{..., meta.request_id="<X-Request-ID from the response>"}` |
| Server errors on the API | `{..., meta.status >= 500}` |
| Slow requests | `{..., meta.duration_ms > 1000}` |
| Failover moment: pod shutdown | `{..., message="shutting down"}`, then `"http server stopped"` |
| Failed sign-ins | `{..., meta.app="accounts-service", meta.path="/api/v1/auth/login", meta.status=401}` |

Everything except `message` and `level` sits in `meta`, so the field name needs
the prefix: `status=500` finds nothing, `meta.status=500` works.

## Receipt OCR function (Cloud Functions)

`receipt-ocr` writes the same JSON lines (`service = "receipt-ocr"`, plus
`object_key` for one receipt), but Cloud Functions delivers them, not Fluent
Bit. They go to the default log group of the folder, and Monium uses the name
of a log group as the `service` label, so look under `service="default"` or
open the function page -> **Логи**. The function is named
`<environment name>-receipts` (`terraform output` in the environment).

| What to show | Query |
|---|---|
| Only function errors (required screenshot) | `{project="folder__<folder id>", service="default", level=ERROR}` |
| One receipt end to end | add `meta.object_key="<object key in raw-uploads>"` |
| Processing failures that will be retried | add `message=*"receipt processing failed, will retry"` |
| Results rejected by transactions-service | add `message=*"result rejected by transactions-service"` |

Execution logs must be enabled (`enable_execution_logs`, Terraform). A file
Vision cannot read is not an error (the receipt is marked unreadable). To get
an ERROR for the screenshot, make transactions-service unreachable while the
function reports a result. The upload link comes from that service, so get
it first:

```sh
API=https://<api domain>; TOKEN=<access_token from POST /api/v1/auth/login>
# 1. Get the signed link (note upload.url and upload.headers in the answer)
curl -s -X POST "$API/api/v1/transactions/<transaction id>/receipts" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"content_type":"image/jpeg"}'
# 2. Stop the service, 3. upload with the headers from upload.headers
kubectl -n antifraud scale deployment/transactions-service --replicas=0
curl -s -X PUT "<upload.url>" -H 'Content-Type: image/jpeg' --data-binary @receipt.jpg
# wait for "receipt processing failed, will retry" with level ERROR, then:
kubectl -n antifraud scale deployment/transactions-service --replicas=2
```

The trigger delivers the event again, so the receipt is still processed
after the service is back.
