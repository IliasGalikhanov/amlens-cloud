# bank-service: demo mini-bank

Balances, customer sign-in and payments for the mobile app. It runs on a
laptop, or on one small server when phones in any network must reach it
([server/README.md](server/README.md)), and asks the AMLens anti-fraud system
about every payment before the money moves.

```
phone (Expo) --Wi-Fi--> bank-service :8090 --HTTPS--> AMLens in the cloud
                        balances, PIN sign-in          rules, analyst console
```

## Run

Needs Docker, Go and Node.js.

1. Copy `.env.example` to `.env` in this directory and fill in the AMLens
   address and an administrator (accounts can be opened only by one). A
   separate administrator for the bank is better than a personal one.
2. From the repository root: `node scripts/bank.mjs`. It prints the address
   for the phone.
3. If the phone cannot connect, allow port 8090 for private networks in
   Windows Firewall. Networks that isolate clients (often at universities)
   will not work; use a phone hotspot.

Without the cloud, `ANTIFRAUD_URL=http://localhost:8080` works with the
stack from `deploy/docker/compose.yaml`.

Data lives in the `bank-pg` container. Traffic between the phone and the
laptop is plain HTTP: use it only for demo data in a network you trust.

## How a payment goes

1. The amount is held (`held` grows, `available` drops) and the payment is
   stored as `processing`, in one database transaction.
2. The payment goes to `POST /api/v1/transactions` in AMLens with its id as
   `Idempotency-Key`, so repeating it can never charge twice.
3. The answer settles it:

| AMLens | Payment | Money |
|---|---|---|
| `approved` | `completed` | moves to the receiver |
| `review` | `review` | stays held until an analyst decides |
| `declined` | `rejected` + `reject_code` | the hold is released |
| no answer | `processing` | stays held, sent again later |

Every 3 seconds the service asks about payments in `review` and repeats
`processing` ones older than 25 seconds.

The customer never sees the risk score, the rule or the analyst's words,
only a general `reject_code`.

## Optional settings

| Variable | Default | Meaning |
|---|---|---|
| `START_BALANCE` | `2000000` | Demo money of a new customer, KZT |
| `DAILY_LIMIT` | `5000000` | Daily limit of new accounts in AMLens |
| `SETTLE_INTERVAL` | `3s` | How often unsettled payments are checked |
| `ANTIFRAUD_TIMEOUT` | `6s` | Timeout of one call to AMLens |
| `JWT_TTL` | `12h` | How long a customer stays signed in |
| `BANK_PORT`, `BANK_PG_PORT` | `8090`, `15433` | Ports; environment only, not `.env` |

API: `GET /openapi.yaml`. Customers get a generated IIN that cannot belong
to a real person; nobody is asked for theirs.

## Tests

```sh
docker run --rm -d -p 55432:5432 -e POSTGRES_PASSWORD=test postgres:17
TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/postgres go test ./services/bank/...
```

Without `TEST_DATABASE_URL` the tests that need PostgreSQL are skipped.
