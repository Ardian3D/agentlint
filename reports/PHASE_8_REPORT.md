# Phase 8 Report: Operations, Analytics, and Abuse Controls

## 1. Phase Status

| Field            | Value                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------- |
| **Status**       | **Implemented — automated security closure complete** — Manual operational review pending |
| **Starting SHA** | `4504816706aaeeb49d835e9622624f3e71ba8150`                                                |
| **Ending SHA**   | `59c76d1c55b495a74a7a02429957cfc80b55bfd7`                                                |
| **Phase 7**      | **ACCEPTED** (2026-07-15)                                                                 |

Do **not** mark Phase 8 ACCEPTED until product-owner operational + security review complete.  
Do **not** begin Phase 9 until Phase 8 is accepted.

## 2. Starting SHA

`4504816706aaeeb49d835e9622624f3e71ba8150` — `docs: accept phase 7 testnet payment review`

## 3. Ending SHA

`59c76d1c55b495a74a7a02429957cfc80b55bfd7` — `fix: close phase 8 operations security gaps`

Prior feature commit: `e3b84eb77b5f22cc3b2e387aab5c1a7580abd9be` — `feat: implement phase 8 operations and abuse controls`

## 4. Objective

Implement operational controls so AgentLint can be safely run in production: kill switches, denylist, quotas, protected operator API, metrics, diagnostics, retention, structured logging redaction — without changing Phase 1–7 scoring, payments rules, or public report contents.

## 5. Existing Operational Baseline

- Phase 6 Redis rate limits (create fail-closed; status/report fail-open)
- Durable audit job queue with lease/reclaim/orphan recovery
- Phase 7 payment reconciliation + settled-without-audit recovery workers
- `usage_events` / `payment_events` / `ai_enrichments` tables
- Health `/health`, readiness `/ready` with postgres/redis/config
- No operator tables or internal ops routes before this phase

## 6. Operational Control Model

- Table `operational_controls` singleton `id=1`
- Fields: acceptNewFree/Paid, executeQueued, aiEnrichment, paymentIntake, maintenanceMessage, version, updatedAt, updatedBy
- CAS updates via `expectedVersion`
- **Security-critical gates always bypass process cache** (authoritative DB read)
- Short cache retained only for informational status/metrics/list paths
- `OperationsService` in `apps/api`

## 7. Free Audit Intake Control

- `POST /api/v1/audits` checks `acceptNewFreeAudits` before prepare/DB/enqueue/target
- 503 `INTAKE_PAUSED` + Retry-After + maintenance message

## 8. Paid Audit Intake Control

- New challenges (no `PAYMENT-SIGNATURE`) gated by `acceptNewPaidAudits` && `paymentIntakeEnabled`
- Signature submission / settlement / recovery **not** blocked by intake pause
- Paid attach uses `skipFreeIntakeGate` so free pause does not abandon settled payments

## 9. Outbound Execution Pause

- `executeQueuedAudits=false` → worker does not claim/process target HTTP
- Claimed-under-race path requeues without marking failed
- Jobs remain in Redis; recovery still reclaims leases

## 10. Payment Behavior During Pause

Documented in `docs/X402_PAYMENTS.md` and `docs/OPERATIONS.md` (scenarios A–E).

## 11. Target Denylist

- Rules: exact_hostname, hostname_suffix, exact_origin
- Public code: `TARGET_NOT_AVAILABLE`
- Checks at free create, paid challenge, execution

## 12. Quotas

Extended Redis dimensions: global create/min, IP, target, payment verify, status/report/payment status (see `docs/ABUSE_CONTROLS.md`).

## 13. Global and Per-Host Concurrency

Redis ZSET leases via `ConcurrencyLeaseManager`; defaults from `AUDIT_GLOBAL_CONCURRENCY` / `AUDIT_PER_HOST_CONCURRENCY`.

## 14. Protected Operator Interface

`/internal/v1/operations/*` — status, controls, metrics, diagnostics, denylist, retention, events.  
No public admin dashboard.

## 15. Operator Authentication

`OPERATOR_TOKEN` secure formats only: **64 hex chars** (32 random bytes) **or** ≥43 base64url chars of 32 random bytes. Rejects weak/repeated/placeholder values. Bearer only; constant-time hash compare; 404 anti-enumeration (including rate-limited invalid attempts); disabled by default when unset.

## 16. Operator Audit Events

Table `operator_events` append-only; control/denylist/retention events with safe before/after.

## 17. Structured Logging

Expanded pino redact paths + `assertNoSecretLeakage` unit sentinels.

## 18. Metrics

Protected JSON + optional Prometheus; no high-cardinality target/IP/handle labels.

## 19. Analytics

Aggregate funnel counts from DB + queue depths (see `docs/ANALYTICS.md`).

## 20. Payment Analytics

Payment intents by status; settled with/without audit counts.

## 21. AI Cost Analytics

Token sums; estimated cost only when finite stored values exist.

## 22. Failure Diagnostics

Protected `/diagnostics` with id/handle **prefixes** and safe error codes only.

## 23. Alerts

Operator events + metrics flags (no vendor SDK). Manual runbook in OPERATIONS.md.

## 24. Health and Readiness

Unchanged core checks; readiness adds informational `operations.operatorSurfaceEnabled`.

## 25. Worker Heartbeats

Redis `agentlint:worker:heartbeat:audit_queue:*` TTL 60s.

## 26. Retention Policy

See `docs/RETENTION.md` — terminal audits 90d, usage 90d, operator events 180d; never payment ledger.

## 27. Retention Implementation

`RetentionService` dry-run/apply via internal routes; bounded batch.

## 28. Backup and Recovery Guidance

Documented in `docs/OPERATIONS.md`.

## 29. Privacy Review

No raw IP analytics storage; hashed rate-limit subjects; metrics redaction guard; denylist public responses omit rule details.

## 30. Database Changes

Migration `0006_operations_controls.sql`: `operational_controls`, `target_denylist`, `operator_events`.

## 31. Fixtures

`pnpm ops:fixture` — offline auth/denylist/redaction checks.

## 32. Tests Added

- `operator-auth.unit.test.ts`
- `denylist-match.unit.test.ts`
- `logger.unit.test.ts`
- `operations.integration.test.ts`
- `architecture/phase8-boundary.test.ts`

## 33. Exact Command Results

Commands run during Phase 8 validation (local workspace; Docker Postgres/Redis available):

| Command                   | Result                                                  |
| ------------------------- | ------------------------------------------------------- |
| `pnpm db:migrate`         | **PASS** — applied `0006_operations_controls.sql`       |
| `pnpm lint`               | **PASS**                                                |
| `pnpm typecheck`          | **PASS**                                                |
| `pnpm test`               | **PASS**                                                |
| `pnpm test:unit`          | **PASS**                                                |
| `pnpm test:integration`   | **PASS** (ops integration against `agentlint_api_test`) |
| `pnpm test:security`      | **PASS**                                                |
| `pnpm test:architecture`  | **PASS** (includes `phase8-boundary`)                   |
| `pnpm test:engine`        | **PASS**                                                |
| `pnpm test:ai`            | **PASS**                                                |
| `pnpm test:web`           | **PASS**                                                |
| `pnpm test:api`           | **PASS**                                                |
| `pnpm test:e2e`           | **PASS** (46 tests)                                     |
| `pnpm test:accessibility` | **PASS** (5 tests)                                      |
| `pnpm test:payments`      | **PASS**                                                |
| `pnpm test:operations`    | **PASS**                                                |
| `pnpm test:public-copy`   | **PASS**                                                |
| `pnpm format:check`       | **PASS** (after `pnpm format`)                          |
| `pnpm build`              | **PASS**                                                |
| `pnpm audit:fixture`      | **PASS** — Phase 4 fixture scores unchanged             |
| `pnpm ai:fixture`         | **PASS** — Phase 5 AI fixtures unchanged                |
| `pnpm x402:fixture`       | **PASS** — Phase 7 payment fixtures unchanged           |
| `pnpm ops:fixture`        | **PASS** — offline ops auth/denylist/redaction          |

Notes:

- No live mainnet payment; no automated internet target scanning.
- No public admin/metrics routes registered.
- Health/readiness paths remain `/health` and `/ready`.

## 34. Phase 4–7 Regression

**Green:** `audit:fixture`, `ai:fixture`, `x402:fixture`, `test:payments`, `test:engine`, `test:web`, `test:e2e`, `test:public-copy`, architecture boundaries.

## 35. Security Review

Pending manual review. Automated: anti-enumeration 404, no public metrics, token not in web, payment pause isolation.

## 36. Manual Review Status

**Pending** — `docs/internal/PHASE_8_MANUAL_TEST.md`

## 37. Risks and Residual Risks

R-030 operator token; R-031 pause misconfiguration. See `docs/RISK_REGISTER.md` v1.12.

## 38. Known Issues

- Prometheus format is minimal text (not full client library)
- Retention does not soft-expire report visibility (hard delete only eligible terminal audits without payment FK)
- No dedicated CLI package binary beyond `ops:fixture` and HTTP operator API

## 39. Deviations from PRD

**Accepted product-owner deviation (MVP):**

> Protected internal API + operator CLI is used instead of a browser operations page for the MVP to avoid introducing a new browser admin-auth surface.

- PRD “protected operations page” / “audit execution dashboard” → `/internal/v1/operations/*` + `pnpm ops:metrics` / `pnpm ops:economics`
- Cost-per-audit is visible via protected `/economics` and `/audit-costs` (not a browser dashboard)
- No heavy monitoring vendor SDK
- Do not claim full PRD browser-dashboard conformance without this deviation

## 40. Remaining Work

- Product-owner manual operational checklist
- Security review of operator surface
- Phase 9 deployment only after acceptance

## 41. Recommended Next Phase

**Do not recommend Phase 9** until product-owner operational review accepts Phase 8.

## 42. Git Status

See ending SHA after `fix: close phase 8 operations security gaps`.  
**No remote created. No `git push`.**  
Status: **Implemented — automated security closure complete / Manual operational review pending** — not ACCEPTED.

---

## Phase 8 Operations Security and Acceptance Closure

### Critical control cache closure

Security gates (`assertFreeIntakeAllowed`, `assertPaidIntakeAllowed`, `isExecutionEnabled`, `isAiEnrichmentEnabled`, `checkTargetDenylist`) use `getControls({ bypassCache: true })` / authoritative denylist load. Multi-instance tests with 60s cache TTL still observe pause immediately.

### Multi-instance pause tests

`controls-multi-instance.integration.test.ts` — two `OperationsService` + two DB clients, shared Postgres.

### Distributed concurrency proof

`concurrency-lease.unit.test.ts` — two managers, shared Redis: global limit, per-host, race, stale expiry, release, fail-closed.

### Operator auth hardening

64-hex / ≥43 base64url; reject repeated/placeholder; duplicate/malformed Authorization; query token rejected; rate-limit still returns 404 (anti-enumeration); label sanitization.

### Per-audit economics

`GET /internal/v1/operations/economics` + `/audit-costs`; CLI `pnpm ops:metrics` / `pnpm ops:economics`; TESTNET ONLY labels; cost per completed audit when known.

### Alert evaluator

Thresholds + Redis cooldown/dedup; safe codes; `/alerts/evaluate`; active counts on status/metrics.

### Heartbeat coverage

`audit_queue`, `audit_orphan_recovery`, `payment_reconciliation`, `settled_audit_recovery`, `alert_evaluator`.

### Readiness

Controls load required; intentional pause remains ready with `operationalMode`.

### Retention hardening

`confirm: APPLY_RETENTION`; advisory lock; oldest-first; batch/hard cap/max runtime.

### Ops fixture count

`pnpm ops:fixture` → **40** offline cases.

### Accepted PRD deviation (MVP)

**Protected internal API + CLI is used instead of a browser operations page for the MVP to avoid introducing a new browser admin-auth surface.** Cost-per-audit remains visible via protected operator economics endpoints and `pnpm ops:economics` / `pnpm ops:metrics`.

### Automated validation (security closure)

| Command                       | Result                          |
| ----------------------------- | ------------------------------- |
| `docker compose up -d` / `ps` | PASS (postgres + redis healthy) |
| `pnpm db:migrate`             | PASS (7 SQL migrations)         |
| `pnpm lint`                   | PASS                            |
| `pnpm typecheck`              | PASS                            |
| `pnpm test`                   | PASS                            |
| `pnpm test:unit`              | PASS                            |
| `pnpm test:integration`       | PASS                            |
| `pnpm test:security`          | PASS (87)                       |
| `pnpm test:architecture`      | PASS                            |
| `pnpm test:engine`            | PASS                            |
| `pnpm test:ai`                | PASS (100)                      |
| `pnpm test:web`               | PASS (91)                       |
| `pnpm test:api`               | PASS (144)                      |
| `pnpm test:e2e`               | PASS (46)                       |
| `pnpm test:accessibility`     | PASS (5)                        |
| `pnpm test:payments`          | PASS (74)                       |
| `pnpm test:operations`        | PASS (47)                       |
| `pnpm test:public-copy`       | PASS                            |
| `pnpm format:check`           | PASS                            |
| `pnpm build`                  | PASS                            |
| `pnpm audit:fixture`          | PASS (Phase 4 scores unchanged) |
| `pnpm ai:fixture`             | PASS (16)                       |
| `pnpm x402:fixture`           | PASS (43)                       |
| `pnpm ops:fixture`            | PASS (**40** cases)             |

No live payment. No external target scan. No non-fixture retention apply.

### Remaining manual review

`docs/internal/PHASE_8_MANUAL_TEST.md` — product-owner + security sign-off.  
**Status: READY_FOR_MANUAL_OPERATIONAL_REVIEW** — not ACCEPTED.
