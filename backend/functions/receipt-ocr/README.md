# receipt-ocr Cloud Function

Recognises cash receipts uploaded for purchases and reports what it read to
transactions-service, which decides whether the receipt confirms the purchase.

```
raw-uploads (new object) --trigger--> receipt-ocr
    1. GET the file from Object Storage            (IAM token of the function)
    2. Vision OCR: recognizeText, ru + kk + en     (IAM token, FOLDER_ID)
    3. parse total, time, fiscal sign, BIN, merchant
    4. PUT <key>.json into processed-data           (full text + parsed fields)
    5. PUT /api/v1/receipts/{id}/result             (service JWT)
```

Only objects named `receipts/{transaction_id}/{receipt_id}-{random}.{jpg|png|pdf}`
are processed; anything else in the bucket is logged and skipped.

## Errors and retries

| Situation | What the function does |
|---|---|
| Storage, Vision or transactions-service unreachable, HTTP 429 or 5xx | returns an error: the trigger delivers the event again |
| File over 10 MB, Vision refuses the image, no total in the text | reports `readable: false`; the receipt becomes `unreadable` |
| transactions-service answers 409 | already processed earlier: done |
| transactions-service answers 404 or 422 | logs ERROR, does not retry |
| Object already deleted | logs WARN, done |

Reporting is idempotent, so a redelivered event cannot change a verdict.
Logs are JSON on stdout with a `level` field for Cloud Logging.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `TRANSACTIONS_URL` | required | Public HTTPS address of the API (through the load balancer) |
| `JWT_SECRET` | required | Same secret as the services; keep it in Lockbox |
| `FOLDER_ID` | required | Folder billed for Vision OCR |
| `JWT_ISSUER` | `antifraud` | Must match the services |
| `PROCESSED_BUCKET` | `processed-data` | Where OCR results are kept |
| `BANK_TIME_ZONE` | `Asia/Almaty` | Time zone of the times printed on receipts |
| `S3_ENDPOINT` | `https://storage.yandexcloud.net` | |
| `OCR_URL` | Vision `recognizeText` endpoint | |
| `IAM_TOKEN` | empty | Local runs only; in the cloud the token comes from the service account |

## Deployment notes (for the infrastructure roles)

- The Terraform examples use `golang123` and `index.Handler`. Use the CI
  artifact or put the contents of this directory at the root of the ZIP and
  remove the `go` directive from the archived `go.mod`. The Cloud Functions
  builder selects the Go version for its plugin. [Go build documentation](https://yandex.cloud/en/docs/functions/lang/golang/dependencies)
- Use the same version of the Lockbox `JWT_SECRET` entry to provision the
  Kubernetes services and the function. Match `JWT_ISSUER` to the services.
  The function reaches the public HTTPS API through Cloud Functions egress.
- The runtime service account reads `raw-uploads` and writes `processed-data`
  with access to the corresponding bucket encryption keys. It has
  `ai.vision.user` in the folder and `lockbox.payloadViewer` on the JWT secret.
- The Object Storage trigger watches object creation under `receipts/`.
  The trigger event supplies the source bucket name. The trigger retries
  invocation errors three times at ten-second intervals before using its
  dead-letter queue.
- See the [Terraform receipts module](../../../terraform/modules/receipts/README.md)
  for VPC placement, ingress and queue configuration.

## Local run

```sh
cd backend/functions/receipt-ocr
go test ./...
TRANSACTIONS_URL=http://127.0.0.1:8081 JWT_SECRET=... FOLDER_ID=... \
IAM_TOKEN=$(yc iam create-token) go run . < event.json
```

`event.json` is an Object Storage trigger message:

```json
{"messages":[{"event_metadata":{"event_type":"yandex.cloud.events.storage.ObjectCreate"},
  "details":{"bucket_id":"raw-uploads","object_id":"receipts/<tx>/<receipt>-ab12cd34.jpg"}}]}
```
