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
| `PROCESSED_BUCKET` | `processed-data` | Where OCR results are kept; empty disables it |
| `BANK_TIME_ZONE` | `Asia/Almaty` | Time zone of the times printed on receipts |
| `S3_ENDPOINT` | `https://storage.yandexcloud.net` | |
| `OCR_URL` | Vision `recognizeText` endpoint | |
| `IAM_TOKEN` | empty | Local runs only; in the cloud the token comes from the service account |

## Deployment notes (for the infrastructure roles)

- Entry point `index.Handler`, Go runtime (the module targets Go 1.21, no
  third-party dependencies). Check the exact runtime name and entry point
  format against the current Cloud Functions documentation.
- Service account of the function (e.g. `sa-functions`), least privilege:
  read on `raw-uploads`, write on `processed-data`, `ai.vision.user`
  (Vision OCR) in the folder, read access to the Lockbox secret with
  `JWT_SECRET`.
- Object Storage trigger on `raw-uploads`, event "create object", prefix
  `receipts/`, with retries enabled (the function relies on them) and a
  dead-letter queue for events that keep failing.
- Timeout about 30 s; memory 128-256 MB is enough.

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
