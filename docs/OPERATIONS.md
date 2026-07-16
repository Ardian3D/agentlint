# AgentLint Operations (Phase 8)

Server-authoritative operational controls for production-safe running of AgentLint.

**Phase 8 status:** **ACCEPTED** (product-owner + security manual review, 2026-07-15).  
Final accepted source SHA: `dfd0894334282e2f21109ee77000c87f270144a8`.  
Manual checklist: `docs/internal/PHASE_8_MANUAL_TEST.md`.

**Phase 9:** packaging (9-B) + supply-chain (9-C) + staging prep (9-D) delivered as docs/scripts only — **no staging/production deploy performed**; Phase 9 **not ACCEPTED**.  
See `docs/internal/PHASE_9_STAGING_PREP.md`, `pnpm staging:config:check`, `pnpm staging:smoke`.

### Production / staging process topology (MVP)

- **API replica count = 1** with co-located workers (`START_WORKERS=true` default).
- Do not horizontal-autoscale the API until capacity-tested (R-033). Staging restart plan: `PHASE_9_STAGING_PREP.md` §9.
- Migrations: `pnpm db:migrate:production` as a **one-shot** job before rollout — never on every API start.
- Graceful shutdown: SIGTERM drains readiness, stops job claim, closes HTTP/pools within `SHUTDOWN_TIMEOUT_MS`.
- Worker heartbeats remain observable via protected `GET /internal/v1/operations/status` when `OPERATOR_TOKEN` is configured.
- Retention is **operator-triggered** (dry-run first), not an automatic in-process scheduler for MVP.
- Staging smoke must not call DeepSeek, wallet, paid settlement, or retention apply.

## Accepted product deviation (MVP)

**Protected internal API + operator CLI** is the MVP operator surface instead of a browser
operations dashboard / admin page. This avoids introducing a browser admin-auth/session system.
This is an explicit deviation from PRD wording (“protected operations page”, “audit execution dashboard”)
accepted by product-owner for Phase 8 MVP.

- Routes: `/internal/v1/operations/*`
- CLI: `pnpm ops:metrics`, `pnpm ops:economics`, `pnpm ops:fixture`
- No public admin UI, no `NEXT_PUBLIC` operator secrets

## Principles

- Controls are **database-backed** (singleton `operational_controls` row). Process restart does not silently clear a runtime pause.
- Multiple API instances share the same control state.
- Updates use **CAS / version** protection (`expectedVersion`).
- **Security-critical gates always read authoritative DB state** (no process-local allow-cache):
  free/paid intake, execution enablement, AI enrichment enablement, denylist enforcement.
- Short in-process cache may still be used only for informational operator status/metrics reads.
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

| Method | Path                         | Purpose                                        |
| ------ | ---------------------------- | ---------------------------------------------- |
| GET    | `/status`                    | Controls + heartbeats + active alert counts    |
| PATCH  | `/controls`                  | CAS control update                             |
| GET    | `/metrics`                   | JSON aggregate metrics                         |
| GET    | `/metrics?format=prometheus` | Prometheus text                                |
| GET    | `/economics`                 | Aggregate economics + cost per completed audit |
| GET    | `/audit-costs`               | Bounded per-audit economics (hashed refs)      |
| GET    | `/diagnostics`               | Safe failure summaries                         |
| GET    | `/denylist`                  | List rules                                     |
| POST   | `/denylist`                  | Add rule                                       |
| DELETE | `/denylist/:id`              | Disable rule                                   |
| POST   | `/retention/dry-run`         | Plan only                                      |
| POST   | `/retention/apply`           | Bounded delete (`confirm: APPLY_RETENTION`)    |
| GET    | `/events`                    | Recent operator events                         |
| POST   | `/alerts/evaluate`           | Run alert evaluator once                       |

### Authentication

- `Authorization: Bearer <OPERATOR_TOKEN>`
- Token from server environment only
- **Secure format:** 64 hex chars (32 bytes) **or** ≥43 char base64url of 32 random bytes
- Weak/repeated/placeholder tokens rejected
- Constant-time comparison (SHA-256 digests)
- Missing/weak token → surface disabled (**404** for all internal ops paths)
- Invalid/missing/malformed/duplicate auth → **404** (anti-enumeration)
- Query credentials rejected (**404**)
- Rate limited (invalid and valid share budget); external response remains **404** when limited (no 429 enumeration)
- `Cache-Control: no-store`; `X-Robots-Tag: noindex, nofollow`
- Production: add reverse-proxy / network restrictions

Generate (do not print into shared logs):

```bash
openssl rand -hex 32
# or
openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
```

### Example

```bash
curl -sS -H "Authorization: Bearer $OPERATOR_TOKEN" \
  http://127.0.0.1:4000/internal/v1/operations/status

curl -sS -X PATCH -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"expectedVersion":1,"acceptNewFreeAudits":false,"maintenanceMessage":"Temporarily unavailable"}' \
  http://127.0.0.1:4000/internal/v1/operations/controls

# Economics / cost per audit
curl -sS -H "Authorization: Bearer $OPERATOR_TOKEN" \
  http://127.0.0.1:4000/internal/v1/operations/economics
```

CLI (token from env only):

```bash
pnpm ops:metrics
pnpm ops:economics
```

Never commit real `OPERATOR_TOKEN` values. Never put the token in `NEXT_PUBLIC_*`.

## Economics and cost per audit

- `GET /internal/v1/operations/economics` — aggregates including **AI estimated cost per completed audit** when known (null when unknown)
- `GET /internal/v1/operations/audit-costs` — bounded rows with HMAC `operationRef` (not UUID/handle)
- Payment amounts are **TESTNET ONLY**, not fiat revenue; no exchange rates/profit/gas invented

## Alerts

Vendor-neutral evaluator:

- Thresholds validated at startup
- Redis-backed cooldown/dedup across API instances
- Safe codes only; no target URLs, wallets, handles, tx hashes, request IDs
- Failure of evaluator must not crash public request processing
- Active counts exposed on `/status` and `/metrics`

## Health and readiness

- `GET /health` — process liveness
- `GET /ready` — config + postgres + redis + **authoritative controls loadable**
  - Intentional intake/execution pause → still ready; `operationalMode` reports `intake_paused` / `execution_paused` / `maintenance` / `normal`
  - Controls load failure → **not ready**
  - Operator surface disabled (no token) remains valid for public app readiness when controls load

## Worker heartbeats

Redis keys `agentlint:worker:heartbeat:<workerType>:<instance>` (TTL 60s):

| workerType               | Coverage                         |
| ------------------------ | -------------------------------- |
| `audit_queue`            | Audit job worker loop            |
| `audit_orphan_recovery`  | Orphan recovery path (same loop) |
| `payment_reconciliation` | Payment reconcile worker         |
| `settled_audit_recovery` | Settled-without-audit recovery   |
| `alert_evaluator`        | Alert evaluation loop            |
| `retention_run`          | Optional while retention active  |

Visible via operator `/status` with `stale` / `ageMs`.

## Backup and recovery runbook

**Distinction:** application recovery is implemented; scheduled backups are **deployment guidance** unless your host configures them. This project does **not** claim managed backup is preconfigured.

### PostgreSQL (system of record)

1. **Backup procedure (guidance):** use managed provider snapshots and/or `pg_dump` logical backups on a schedule; encrypt at rest in object storage; restrict access.
2. Include: audits, payments, `operational_controls`, `target_denylist`, `operator_events`, AI enrichment, usage events.
3. **Restore-test procedure:** restore to isolated DB; run migrations if needed; point staging `DATABASE_URL`; verify `/ready`; smoke free create (if intake open); verify a known settled payment row; re-check denylist/controls version.
4. **Restore verification checklist:** `/health` ok; `/ready` ready; controls load; sample report read; no secrets from prod in non-prod.
5. **Migrations:** forward-only; on failure, fix forward (do not invent destructive down migrations in production).
6. **Migration failure recovery:** restore from pre-migration backup if unrecoverable; re-apply known-good migration set.

### Redis

1. **Total Redis loss:** Postgres remains authority for audits/payments/controls/denylist.
2. **Queue/outbox reconstruction:** audit orphan recovery re-enqueues pending DB audits after grace; outbox drain path recovers failed enqueues.
3. Worker heartbeats reset naturally (new TTLs after restart).
4. Rate-limit counters reset (brief allowance window — acceptable; create still fails closed if Redis down).

### Payments (implemented application recovery)

1. Settlement reconciliation worker continues while **intake** paused.
2. Settled-without-audit recovery attaches audit once (`skipFreeIntakeGate`).
3. Never double-settle; never re-charge.

### Operational controls / denylist

1. After DB restore, controls and denylist rows restore with data.
2. If missing singleton controls row, `ensureDefault` recreates open defaults — **verify** after restore that pause state matches intent.

### Secret rotation (manual operator procedure)

| Secret                    | Procedure                                                                                       |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| `OPERATOR_TOKEN`          | Generate new strong token; set env; rolling restart; old token invalid immediately; no DB store |
| OKX credentials           | Rotate in OKX console; update env; restart payment-enabled processes; x402 remains testnet      |
| DeepSeek key              | Rotate provider key; update env; restart; AI disabled if missing when required                  |
| DB credentials            | Rotate at provider; update `DATABASE_URL`; restart; verify `/ready`                             |
| Redis credentials         | Rotate; update `REDIS_URL`; restart; expect queue/rate-limit cold start                         |
| `PERSISTENCE_HASH_SECRET` | **High impact** — changes hashes; only with planned migration; prefer not rotating casually     |

## Related docs

- `docs/ABUSE_CONTROLS.md`
- `docs/ANALYTICS.md`
- `docs/RETENTION.md`
- `docs/X402_PAYMENTS.md` (pause × payment interaction)
- `docs/internal/PHASE_8_MANUAL_TEST.md`
