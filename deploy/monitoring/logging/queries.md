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
