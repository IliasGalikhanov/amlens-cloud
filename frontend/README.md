# AERO frontend

The analyst console of the FinTech anti-fraud system: review queue, accounts,
scoring rules, money-movement graph and analytics. React 19, TypeScript, Vite,
TanStack Query, React Router, Recharts, three.js. The interface is in
Russian.

The backend API is the source of truth: see [`backend/README.md`](../backend/README.md),
[`backend/docs/contracts.md`](../backend/docs/contracts.md) and the services'
`openapi.yaml`. The analytics endpoints follow
[`docs/analytics-api.md`](docs/analytics-api.md).

## Screens

| Path | What it does | API |
|---|---|---|
| `/login` | Sign-in; the session (JWT) lives in `sessionStorage` until `expires_at`, the role comes from `/auth/me` | accounts |
| `/overview` | Live 3D network of accounts and operations (three.js) with the latest operations and money loops, then operations per hour or day, funnel, score bins, rule hits, weekday × hour heatmap | `/stats/*`, `/rules/stats`, transactions |
| `/queue/:id?` | Operations in review as a 3D stack of cards: J/K to move, A to approve, D to decline with a reason, or drag the card; fired rules, how the operation compares with the client's history | transactions, evaluations |
| `/transactions/:id` | Operation card: parties, scoring explanation, decision, cash receipt upload (presigned PUT) and verdict | transactions, evaluations, Object Storage |
| `/accounts`, `/accounts/:id` | 3D relief of risk (three.js: a row per client, time to the right, score as height), then the list with search by name, number or IIN, riskiest first; card with risk profile and role-aware actions (block, unblock, limit, close) | accounts, transactions |
| `/rules`, `/rules/:id`, `/rules/new` | 3D gates (three.js): operations fly through every rule and rise by the points of the ones that fired; the list of rules with hit counts; editor (admin) with "Проверить на истории" backtest | rules, `/rules/stats`, `/rules/simulate`, transactions, evaluations |
| `/transfers` | 3D spirals (three.js): people are posts, every transfer of a loop climbs one step, so money that came back closes the turn; groups of loops, one person or pair, a card with their transfers | transactions, accounts |

Roles: `admin` can do everything; `analyst` reads, blocks accounts and decides
operations, but cannot unblock, close, change limits or edit rules. The
interface hides what a role cannot do; the backend checks every call.

## Layout

```
src/
  app/            router, top bar, user menu, error page
  shared/
    api/          typed clients: http.ts (errors → ApiError), accounts, transactions, scoring, stats
    lib/          money as decimal strings, dates in Asia/Almaty, labels, error texts
    ui/           notices, badges, score ring and chip, icons, chart theme and tooltips
  features/
    auth/ accounts/ queue/ transactions/ receipts/ scoring/ rules/ overview/ transfers/
dev/              local backend, demo data, OCR stand-in (not shipped)
docs/             analytics API contract
```

Pure logic (money, stats mapping, graph and circles, layouts, filters, backtest
comparison) sits in `*.ts` files next to the screens and is tested with
`node --test` (`*.test.mjs`); components stay thin.

## Run locally

Node from [`.nvmrc`](.nvmrc) (24.11), Go 1.25 and Docker running.

```sh
npm ci
npm run backend   # PostgreSQL :15432 and MinIO :9000 in Docker, the three Go services on :18081, :18091, :18085
npm run seed      # analyst user, accounts, review cases, a ring of transfers, a blocked account
npm run history   # optional: 400 operations spread over the last 7 days, for the charts
npm run dev       # http://localhost:5173
```

Sign in as `admin@bank.kz` / `change-me-please` or `analyst@bank.kz` /
`analyst-pass-2026` (values in [`dev/config.mjs`](dev/config.mjs), local only).

Vite forwards API paths to the service that owns them, the same split the load
balancer makes in the cloud:

| Path | Service |
|---|---|
| `/api/v1/auth`, `/users`, `/accounts` | accounts :18081 (`ACCOUNTS_URL`) |
| `/api/v1/transactions`, `/receipts`, `/stats` | transactions :18091 (`TRANSACTIONS_URL`) |
| `/api/v1/rules`, `/policy`, `/evaluations` | scoring :18085 (`SCORING_URL`) |

Dev scripts:

- `npm run seed -- --force` adds another batch; `npm run seed -- --review` adds a few review cases.
- `npm run history -- 800 14` creates operations through the API and moves them
  into the past days directly in the local database (the backend stamps
  operations with the current time). Local Docker database only.
- `node dev/receipt-result.mjs <transaction_id> [verified|mismatch|unreadable]`
  plays the receipt-ocr Cloud Function: after a receipt is uploaded, it posts
  the OCR result with a service token, so the verdict appears in the card.

Notes:

- **Backend repository tests need their own database.** They empty the tables
  they use, so never point `TEST_DATABASE_URL` at the dev database:
  ```sh
  docker exec af-pg createdb -U postgres antifraud_test
  TEST_DATABASE_URL="postgres://postgres:dev@localhost:15432/antifraud_test?sslmode=disable" go test ./...
  ```
- On Windows, Hyper-V reserves port ranges after a reboot
  (`netsh interface ipv4 show excludedportrange protocol=tcp`). If a port
  is taken, change it in `dev/config.mjs` and remove the container
  (`docker rm -f af-pg`).
- Stop the services with Ctrl+C; the containers keep running
  (`docker rm -f af-pg af-minio` removes them with their data).

## Checks

```sh
npm test        # node --test over src/**/*.test.mjs
npm run build   # tsc -b and vite build
```

CI runs both (`.github/workflows/ci.yml`).

## Deployment

`npm run build` produces a static site in `dist/` that calls the API on the
same origin under `/api/v1/...`. The web server serves `dist/` with a fallback
to `index.html` and routes the API prefixes to the services as in the table
above (including `/api/v1/stats` → transactions-service). The browser uploads
receipts straight to Object Storage, so the `raw-uploads` bucket needs CORS
allowing `PUT` with `Content-Type` from the site's origin.

Charts, the transfer graph and the rule backtest load in their own chunks, so
the first screen stays light.

## Design

Light grey page, flat white cards rounded to 24 px, black pill buttons, one
blue-violet gradient tile per screen for the main figure, Inter as the
typeface. Colour carries meaning only: green approved, orange review, red
declined; the accent marks what you can act on. Tokens live in
`src/styles/tokens.css`; shared controls in `src/styles/base.css` and
`src/shared/ui/ui.css`.
