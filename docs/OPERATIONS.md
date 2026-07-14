# AgentLint Operations (Phase 8)

Server-authoritative operational controls for production-safe running of AgentLint.

## Principles

- Controls are **database-backed** (singleton `operational_controls` row). Process restart does not silently clear a runtime pause.
- Multiple API instances share the same control state.
- Updates use **CAS / version** protection (`expectedVersion`).
- Public clients cannot alter controls.
- Operator bearer tokens are **never** stored in the control record or logs.
- Payment reconciliation and settled-without-audit recovery continue when **intake** is paused.
- Execution pause is separate from intake pause.

## Control fields

| Field                     | Meaning                                              |
| ------------------------- | ---------------------------------------------------- |
| `acceptNewFreeAudits`     | Gate `POST /api/v1/audits` new free creates          |
| `acceptNewPaidAudits`     | Gate new paid challenges (`POST /asp/v1/audit` 402)  |
| `paymentIntakeEnabled`    | Master paid intake switch (with acceptNewPaidAudits) |
| `executeQueuedAudits`     | Workers may initiate new target HTTP                 |
| `aiEnrichmentEnabled`     | Optional AI enrichment after completed audits        |
| `maintenanceMessage`      | Safe public message on 503 intake pauses             |
| `version`                 | CAS version                                          |
| `updatedAt` / `updatedBy` | Audit metadata (safe operator label)                 |

## Kill switches

### Free intake paused

- HTTP **503** `INTAKE_PAUSED` + `Retry-After`
- No audit row, no enqueue, no target call
- Status/report reads remain available

### Paid intake paused

- New challenges rejected with **503** before payment session / wallet signature
- **Does not** stop verification, settlement reconciliation, or recovery for existing intents
- Settled payments are never abandoned or double-charged

### Execution paused

- Workers **do not** start new target HTTP
- Jobs remain durably queued; audits stay `pending` / processing product state (not failed for pause)
- Already-running bounded HTTP may finish (no hard-kill of in-flight sample by default)
- Resume drains queue idempotently
- Payment settlement while paused: keep settled state; attach audit once; queue waits for execution resume

## Protected operator interface

Routes under `/internal/v1/operations/*` (not a public admin dashboard):

| Method | Path                         | Purpose                |
| ------ | ---------------------------- | ---------------------- |
| GET    | `/status`                    | Controls + heartbeats  |
| PATCH  | `/controls`                  | CAS control update     |
| GET    | `/metrics`                   | JSON aggregate metrics |
| GET    | `/metrics?format=prometheus` | Prometheus text        |
| GET    | `/diagnostics`               | Safe failure summaries |
| GET    | `/denylist`                  | List rules             |
| POST   | `/denylist`                  | Add rule               |
| DELETE | `/denylist/:id`              | Disable rule           |
| POST   | `/retention/dry-run`         | Plan only              |
| POST   | `/retention/apply`           | Bounded delete         |
| GET    | `/events`                    | Recent operator events |

### Authentication

- `Authorization: Bearer <OPERATOR_TOKEN>`
- Token from server environment only; min length **32**
- Constant-time comparison (SHA-256 digests)
- Missing/weak token → surface disabled (**404** for all internal ops paths)
- Invalid/missing auth → **404** (anti-enumeration)
- Rate limited; `Cache-Control: no-store`; `X-Robots-Tag: noindex, nofollow`
- No credentials in query strings; no permissive CORS on these routes
- Production: add reverse-proxy / network restrictions

### Example

```bash
# Status
curl -sS -H "Authorization: Bearer $OPERATOR_TOKEN" \
  http://127.0.0.1:4000/internal/v1/operations/status

# Pause free intake
curl -sS -X PATCH -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"expectedVersion":1,"acceptNewFreeAudits":false,"maintenanceMessage":"Temporarily unavailable"}' \
  http://127.0.0.1:4000/internal/v1/operations/controls
```

Never commit real `OPERATOR_TOKEN` values. Never put the token in `NEXT_PUBLIC_*`.

## Health and readiness

- `GET /health` — process liveness (unchanged)
- `GET /ready` — postgres + redis + config; reports `operations.operatorSurfaceEnabled` informationally (does not require operator token)

## Worker heartbeats

Audit queue workers write Redis keys `agentlint:worker:heartbeat:audit_queue:<instance>` (TTL 60s). Visible via operator status.

## Backup and recovery (guidance)

1. Take PostgreSQL logical/physical backups on a schedule; include `operational_controls`, `target_denylist`, `operator_events`, payment tables.
2. Redis is durable for queues but not the system of record for audits/payments — Postgres is.
3. After restore: verify `/ready`, re-read controls, confirm payment reconciliation worker is running if x402 enabled.
4. Do not restore production secrets into non-production.

## Related docs

- `docs/ABUSE_CONTROLS.md`
- `docs/ANALYTICS.md`
- `docs/RETENTION.md`
- `docs/X402_PAYMENTS.md` (pause × payment interaction)
- `docs/internal/PHASE_8_MANUAL_TEST.md`
