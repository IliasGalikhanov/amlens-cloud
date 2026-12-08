# Analytics API: draft contract

Status: **draft for review** by the backend owner. Nothing here exists yet.
When agreed, the YAML blocks go into the services' `openapi.yaml`
(`backend/services/transactions/...` and `backend/services/scoring/...`),
the backend implements them, and the frontend switches to them.

Why: today the overview, the heatmap and the rule hit counts are computed in
the browser from the latest 2000 transactions (`GET /transactions`, paged) and
one `GET /evaluations/{id}` per flagged operation. That is capped, slow on
real volumes and cannot replay rules. Two additions fix it:

| Part | Service | Endpoints |
|---|---|---|
| A. Statistics | transactions-service | `GET /api/v1/stats/summary`, `/stats/activity`, `/stats/scores`, `/stats/heatmap` |
| A. Rule statistics | scoring-service | `GET /api/v1/rules/stats` |
| B. Rule backtest | scoring-service | `POST /api/v1/rules/simulate` |

## Conventions (all new endpoints)

- **Access:** admin and analyst (`people` in the routers). Not the service role.
- **Window:** query `from`, `to` — RFC 3339 instants, `from` inclusive, `to`
  exclusive. Default: the last 24 h ending now. `from < to`, at most 92 days;
  otherwise 422 `validation_failed` with `field` = `from` or `to`.
- **Time zone:** buckets, weekdays and hours are in `BANK_TIME_ZONE`
  (Asia/Almaty), the same zone the daily limit and the night rule use. Every
  response that buckets by time echoes `time_zone`.
- **Money:** as everywhere, `{"amount": "1500.00", "currency": "KZT"}`, never
  summed across currencies: sums come as a list, one entry per currency.
- **Errors:** the common `{"error": {"code", "message", "field"}}`.
- **Status of an operation** is the stored one (`pending`, `review`, `approved`,
  `declined`), counted at the time of the request.
- **Empty buckets are returned** with zeros, so charts need no gap filling.

## A. Statistics

### transactions-service

```yaml
paths:
  /api/v1/stats/summary:
    get:
      tags: [stats]
      summary: Headline numbers for a window and the window just before it (admin, analyst)
      parameters:
        - $ref: "#/components/parameters/From"
        - $ref: "#/components/parameters/To"
      responses:
        "200":
          description: Summary
          content:
            application/json:
              schema:
                type: object
                required: [from, to, current, previous, waiting]
                properties:
                  from: { type: string, format: date-time }
                  to: { type: string, format: date-time }
                  current: { $ref: "#/components/schemas/WindowTotals" }
                  previous:
                    description: The same length of time right before `from`, for "+12 % to the previous day".
                    allOf: [{ $ref: "#/components/schemas/WindowTotals" }]
                  waiting:
                    description: Operations in review now, whatever the window.
                    type: object
                    required: [count]
                    properties:
                      count: { type: integer, example: 31 }
                      oldest_created_at: { type: string, format: date-time, nullable: true }
        "422": { $ref: "#/components/responses/Validation" }

  /api/v1/stats/activity:
    get:
      tags: [stats]
      summary: Operations per hour or per day, split by status (admin, analyst)
      parameters:
        - $ref: "#/components/parameters/From"
        - $ref: "#/components/parameters/To"
        - name: bucket
          in: query
          schema: { type: string, enum: [hour, day], default: hour }
          description: "hour allows at most 7 days (168 buckets); day at most 92."
      responses:
        "200":
          description: One entry per bucket, oldest first, empty buckets included
          content:
            application/json:
              schema:
                type: object
                required: [bucket, time_zone, items]
                properties:
                  bucket: { type: string, enum: [hour, day] }
                  time_zone: { type: string, example: Asia/Almaty }
                  items:
                    type: array
                    items:
                      type: object
                      required: [start, total, by_status]
                      properties:
                        start: { type: string, format: date-time, description: Bucket start as an instant }
                        total: { type: integer }
                        by_status: { $ref: "#/components/schemas/StatusCounts" }
        "422": { $ref: "#/components/responses/Validation" }

  /api/v1/stats/scores:
    get:
      tags: [stats]
      summary: How many operations got each risk score, in bins (admin, analyst)
      parameters:
        - $ref: "#/components/parameters/From"
        - $ref: "#/components/parameters/To"
        - name: width
          in: query
          schema: { type: integer, enum: [5, 10, 20], default: 10 }
      responses:
        "200":
          description: Bins from 0 up; the last bin includes 100
          content:
            application/json:
              schema:
                type: object
                required: [bins, unscored]
                properties:
                  bins:
                    type: array
                    items:
                      type: object
                      required: [from, to, count]
                      properties:
                        from: { type: integer, example: 40 }
                        to: { type: integer, example: 49, description: Inclusive }
                        count: { type: integer }
                  unscored:
                    type: integer
                    description: Operations without a score (declined before scoring, or scoring was down).
        "422": { $ref: "#/components/responses/Validation" }

  /api/v1/stats/heatmap:
    get:
      tags: [stats]
      summary: Operations by weekday and hour of the bank day (admin, analyst)
      parameters:
        - $ref: "#/components/parameters/From"
        - $ref: "#/components/parameters/To"
      responses:
        "200":
          description: Always 168 cells, Monday 00 first
          content:
            application/json:
              schema:
                type: object
                required: [time_zone, cells]
                properties:
                  time_zone: { type: string, example: Asia/Almaty }
                  cells:
                    type: array
                    minItems: 168
                    maxItems: 168
                    items:
                      type: object
                      required: [weekday, hour, count, flagged]
                      properties:
                        weekday: { type: integer, minimum: 1, maximum: 7, description: ISO, 1 = Monday }
                        hour: { type: integer, minimum: 0, maximum: 23 }
                        count: { type: integer }
                        flagged: { type: integer, description: Of these, in review or declined }
        "422": { $ref: "#/components/responses/Validation" }

components:
  parameters:
    From: { name: from, in: query, schema: { type: string, format: date-time }, description: "Inclusive; default to - 24 h" }
    To: { name: to, in: query, schema: { type: string, format: date-time }, description: "Exclusive; default now" }
  schemas:
    StatusCounts:
      type: object
      required: [pending, review, approved, declined]
      properties:
        pending: { type: integer }
        review: { type: integer }
        approved: { type: integer }
        declined: { type: integer }
    WindowTotals:
      type: object
      required: [total, by_status, at_risk]
      properties:
        total: { type: integer, example: 123 }
        by_status: { $ref: "#/components/schemas/StatusCounts" }
        at_risk:
          description: Sum of operations in review or declined, one entry per currency.
          type: array
          items:
            type: object
            properties:
              amount: { type: string, example: "11600000.00" }
              currency: { type: string, example: KZT }
```

Implementation sketch (PostgreSQL; existing indexes `transactions_created_idx`
and `transactions_status_created_idx` cover the filters):

```sql
-- activity: $1 from, $2 to, $3 'hour'|'day', $4 time zone
SELECT date_trunc($3, created_at AT TIME ZONE $4) AS start_local,
       count(*) FILTER (WHERE status = 'approved') AS approved,
       count(*) FILTER (WHERE status = 'review')   AS review,
       count(*) FILTER (WHERE status = 'declined') AS declined,
       count(*) FILTER (WHERE status = 'pending')  AS pending
FROM transactions.transactions
WHERE created_at >= $1 AND created_at < $2
GROUP BY 1 ORDER BY 1;           -- fill empty buckets in Go

-- scores
SELECT least(risk_score / $3, (100 / $3) - 1) AS bin, count(*)
FROM transactions.transactions
WHERE created_at >= $1 AND created_at < $2 AND risk_score IS NOT NULL
GROUP BY 1;

-- heatmap
SELECT extract(isodow FROM created_at AT TIME ZONE $3)::int AS weekday,
       extract(hour   FROM created_at AT TIME ZONE $3)::int AS hour,
       count(*), count(*) FILTER (WHERE status IN ('review', 'declined'))
FROM transactions.transactions
WHERE created_at >= $1 AND created_at < $2
GROUP BY 1, 2;
```

Each is one query per request; a 30-day window on 1 M rows stays well under
the 1 s p95 alert. Metrics come for free from the HTTP middleware (route label).

### scoring-service

```yaml
paths:
  /api/v1/rules/stats:
    get:
      tags: [rules]
      summary: How often each rule fired in a window (admin, analyst)
      parameters:
        - { name: from, in: query, schema: { type: string, format: date-time } }
        - { name: to, in: query, schema: { type: string, format: date-time } }
      responses:
        "200":
          description: Every rule, including those that never fired (hits 0), most hits first
          content:
            application/json:
              schema:
                type: object
                required: [evaluations, items]
                properties:
                  evaluations: { type: integer, description: Evaluations in the window }
                  items:
                    type: array
                    items:
                      type: object
                      required: [rule_id, name, kind, enabled, hits, points, by_decision]
                      properties:
                        rule_id: { type: string, format: uuid }
                        name: { type: string }
                        kind: { $ref: "#/components/schemas/RuleKind" }
                        enabled: { type: boolean }
                        hits: { type: integer, description: Evaluations where the rule fired }
                        points: { type: integer, description: Score it added in total }
                        by_decision:
                          description: The scoring decision of the evaluations it fired in.
                          type: object
                          properties:
                            approve: { type: integer }
                            review: { type: integer }
                            decline: { type: integer }
        "422": { $ref: "#/components/responses/Error" }
```

```sql
SELECT hit->>'rule_id' AS rule_id, count(*) AS hits, sum((hit->>'score')::int) AS points,
       count(*) FILTER (WHERE e.decision = 'approve') AS approve,
       count(*) FILTER (WHERE e.decision = 'review')  AS review,
       count(*) FILTER (WHERE e.decision = 'decline') AS decline
FROM scoring.evaluations e, jsonb_array_elements(e.hits) AS hit
WHERE e.occurred_at >= $1 AND e.occurred_at < $2
GROUP BY 1;                       -- then join the rules list in Go
```

A new index `evaluations (occurred_at)` keeps this fast; today only
`(account_id, occurred_at)` exists.

## B. Rule backtest ("what if")

An admin edits a rule or the thresholds and asks: on the operations of the
last N days, what would scoring have decided? The answer compares "as stored"
with "as it would be", in totals, per day and for the operations that change.

```yaml
paths:
  /api/v1/rules/simulate:
    post:
      tags: [rules]
      summary: Replay past evaluations with a changed rule set; nothing is stored (admin, analyst)
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [from, to]
              properties:
                from: { type: string, format: date-time }
                to: { type: string, format: date-time, description: "At most 31 days after from" }
                changes:
                  description: Applied to the current rules, in order. Empty = replay the current rules as they are.
                  type: array
                  maxItems: 20
                  items:
                    type: object
                    required: [op]
                    properties:
                      op: { type: string, enum: [replace, add, disable] }
                      rule_id: { type: string, format: uuid, description: For replace and disable }
                      rule:   # for replace and add: the same body as POST /rules
                        $ref: "#/components/requestBodies/Rule/content/application~1json/schema"
                policy:
                  description: Candidate thresholds; omitted fields keep the current ones.
                  type: object
                  properties:
                    review_at: { type: integer, minimum: 1, maximum: 100 }
                    decline_at: { type: integer, minimum: 1, maximum: 100 }
                sample:
                  type: integer
                  minimum: 0
                  maximum: 100
                  default: 25
                  description: How many changed operations to list
      responses:
        "200":
          description: Before and after
          content:
            application/json:
              schema:
                type: object
                required: [evaluations, before, after, transitions, daily, changed, incomplete]
                properties:
                  evaluations: { type: integer, description: Evaluations replayed }
                  before: { $ref: "#/components/schemas/DecisionCounts" }
                  after: { $ref: "#/components/schemas/DecisionCounts" }
                  transitions:
                    description: "How decisions moved, e.g. approve -> review: 14. Only non-zero pairs."
                    type: array
                    items:
                      type: object
                      properties:
                        from: { type: string, enum: [approve, review, decline] }
                        to: { type: string, enum: [approve, review, decline] }
                        count: { type: integer }
                  daily:
                    description: Per bank day, before and after; for the chart.
                    type: array
                    items:
                      type: object
                      properties:
                        date: { type: string, format: date, example: "2026-12-07" }
                        before: { $ref: "#/components/schemas/DecisionCounts" }
                        after: { $ref: "#/components/schemas/DecisionCounts" }
                  rules:
                    description: Hits per rule before and after (added rules have before 0).
                    type: array
                    items:
                      type: object
                      properties:
                        rule_id: { type: string }
                        name: { type: string }
                        hits_before: { type: integer }
                        hits_after: { type: integer }
                  changed:
                    description: A sample of operations whose decision changed, biggest score change first.
                    type: array
                    items:
                      type: object
                      properties:
                        transaction_id: { type: string, format: uuid }
                        occurred_at: { type: string, format: date-time }
                        amount: { $ref: "#/components/schemas/Money" }
                        score_before: { type: integer }
                        score_after: { type: integer }
                        decision_before: { type: string }
                        decision_after: { type: string }
                  incomplete:
                    description: >
                      Evaluations whose stored facts could not support every rule
                      (see "Facts" below), with the reason. They are replayed
                      with those rules treated as not firing.
                    type: object
                    properties:
                      count: { type: integer }
                      reasons: { type: array, items: { type: string, enum: [merchant_name_missing] } }
        "409": { $ref: "#/components/responses/Error" }   # rule_name_taken in an added rule
        "422": { $ref: "#/components/responses/Error" }   # validation_failed, field e.g. changes[0].rule.params.max_count

components:
  schemas:
    DecisionCounts:
      type: object
      required: [approve, review, decline]
      properties:
        approve: { type: integer }
        review: { type: integer }
        decline: { type: integer }
```

### Facts: what the replay needs from storage

The replay rebuilds `domain.Facts` for each stored evaluation:

| Fact | Where it comes from | Ready? |
|---|---|---|
| amount, currency, kind, account, counterparty, occurred_at | `scoring.evaluations` columns | yes |
| local hour (night rule) | `occurred_at` in `BANK_TIME_ZONE` | yes |
| recent counts (velocity) | other evaluations of the account before `occurred_at` | yes, same query as live scoring |
| transfer neighbourhood (cycle, ring) | evaluations with `kind = 'transfer'` before `occurred_at` | yes, same loader as live scoring |
| **merchant name** (merchant_keywords) | **not stored** | **needs a migration** |

Proposed migration: `ALTER TABLE scoring.evaluations ADD COLUMN merchant_name text NOT NULL DEFAULT ''`,
written by `POST /evaluations` from now on. Older evaluations keep `''`; for
them `merchant_keywords` cannot fire, and the response counts them in
`incomplete` so the interface can say so instead of showing a wrong "after".

Notes for the implementation:

- Read only: no evaluation, rule or metric counter is written. The rules in
  `changes` are validated exactly like `POST /rules` (same `ValidationError`s,
  field names prefixed with `changes[i].rule.`).
- Cost: one pass over at most 31 days of evaluations, with the history loaders
  reused per account. Cap at 50 000 evaluations; above that, 422 with
  `field: to` and a message asking for a shorter window.
- The decision compared is **scoring's** (`approve`, `review`, `decline`), not
  the final transaction status: daily limits and blocked accounts are applied
  later by transactions-service and do not change with the rules.

## How the frontend will use it

| Screen | Today (browser) | With the API |
|---|---|---|
| Overview tiles | `kpis()` over 2000 rows | `/stats/summary` |
| Operations per hour/day | `activity()` | `/stats/activity?bucket=hour\|day` |
| Risk score bins | `scoreHistogram()` | `/stats/scores` |
| Heatmap | `heatmap()` over 30 days | `/stats/heatmap` |
| Top rules, "Срабатывало" column | one `GET /evaluations/{id}` per flagged operation, 150 max | `/rules/stats` |
| Rule editor | — | "Проверить на истории": `POST /rules/simulate` with the edited rule as `replace` (or `add` for a new one); shows before/after totals, the daily chart, transitions and the changed operations |

The transfer graph and the account profile keep using the transaction list:
they need individual operations, not aggregates.

## Open questions for the backend owner

1. Window limits: 92 days for stats, 31 for simulate, 168 hourly buckets — fine?
2. Should `simulate` be admin only? It only reads, but it is the heaviest call.
3. Merchant name migration: acceptable now, or replay without that rule for a while?
4. `/stats/*` in transactions-service needs a new route prefix on the load balancer
   (`/api/v1/stats` → transactions-service). Role 3 has to add it next to
   `/api/v1/transactions` and `/api/v1/receipts`.
