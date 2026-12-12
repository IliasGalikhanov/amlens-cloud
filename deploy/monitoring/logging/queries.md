# Cloud Logging queries for the demo

The services write one JSON object per line to stdout (fields `time`,
`level`, `msg`, `service`, and for HTTP requests `method`, `path`,
`status`, `duration_ms`, `request_id`). Fluent Bit puts the JSON into
`json_payload`. Open Cloud Logging, log group `antifraud-pods`, and use:

| What to show | Query |
|---|---|
| Only errors (required screenshot) | `level = "ERROR"` |
| Errors of one service | `level = "ERROR" and json_payload.service = "transactions-service"` |
| Warnings and errors | `level >= WARN` |
| One request through all services | `json_payload.request_id = "<X-Request-ID from the response>"` |
| Server errors on the API | `json_payload.status >= 500` |
| Slow requests | `json_payload.duration_ms > 1000` |
| Failover moment: pod shutdown | `json_payload.msg = "shutting down" or json_payload.msg = "http server stopped"` |
| Failed sign-ins | `json_payload.service = "accounts-service" and json_payload.path = "/api/v1/auth/login" and json_payload.status = 401` |

If `level` is not recognized as the record level, use
`json_payload.level = "ERROR"` instead.

## Receipt OCR function (Cloud Functions)

`receipt-ocr` writes the same JSON lines (`service = "receipt-ocr"`, plus
`object_key` for one receipt). Its logs do not go through Fluent Bit: Cloud
Functions sends them to the folder's **default** log group, because the
Terraform function has no `log_group_id`. Open Cloud Logging, log group
`default`, or the function page -> **Logs**. The function is named
`<environment name>-receipts` (`terraform output` in the environment).

| What to show | Query |
|---|---|
| Only function errors (required screenshot) | `resource_type = "serverless.function" and level = "ERROR"` |
| Errors of this function only | `resource_type = "serverless.function" and resource_id = "<function ID>" and level = "ERROR"` |
| One receipt end to end | `json_payload.object_key = "<object key in raw-uploads>"` |
| Processing failures that will be retried | `json_payload.msg = "receipt processing failed, will retry"` |
| Results rejected by transactions-service | `json_payload.msg = "result rejected by transactions-service"` |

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
