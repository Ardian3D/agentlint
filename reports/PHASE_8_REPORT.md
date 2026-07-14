# Phase 8 Report: Operations, Analytics, and Abuse Controls

## 1. Phase Status

| Field            | Value                                                           |
| ---------------- | --------------------------------------------------------------- |
| **Status**       | **Implemented (automated)** — Manual operational review pending |
| **Starting SHA** | `4504816706aaeeb49d835e9622624f3e71ba8150`                      |
| **Ending SHA**   | _(set after `feat: implement phase 8 operations and abuse controls`)_ |
| **Phase 7**      | **ACCEPTED** (2026-07-15)                                       |

Do **not** mark Phase 8 ACCEPTED until product-owner operational + security review complete.  
Do **not** begin Phase 9 until Phase 8 is accepted.

## 2. Starting SHA

`4504816706aaeeb49d835e9622624f3e71ba8150` — `docs: accept phase 7 testnet payment review`

## 3. Ending SHA

Git commit message: `feat: implement phase 8 operations and abuse controls`  
SHA recorded in §1 after commit on `master` (no remote push).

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
- Short in-process cache (2s) for hot paths; DB remains authority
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

`OPERATOR_TOKEN` ≥32 chars, Bearer, constant-time hash compare, 404 anti-enumeration, disabled by default.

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

| Command | Result |
| ------- | ------ |
| `pnpm db:migrate` | **PASS** — applied `0006_operations_controls.sql` |
| `pnpm lint` | **PASS** |
| `pnpm typecheck` | **PASS** |
| `pnpm test` | **PASS** |
| `pnpm test:unit` | **PASS** |
| `pnpm test:integration` | **PASS** (ops integration against `agentlint_api_test`) |
| `pnpm test:security` | **PASS** |
| `pnpm test:architecture` | **PASS** (includes `phase8-boundary`) |
| `pnpm test:engine` | **PASS** |
| `pnpm test:ai` | **PASS** |
| `pnpm test:web` | **PASS** |
| `pnpm test:api` | **PASS** |
| `pnpm test:e2e` | **PASS** (46 tests) |
| `pnpm test:accessibility` | **PASS** (5 tests) |
| `pnpm test:payments` | **PASS** |
| `pnpm test:operations` | **PASS** |
| `pnpm test:public-copy` | **PASS** |
| `pnpm format:check` | **PASS** (after `pnpm format`) |
| `pnpm build` | **PASS** |
| `pnpm audit:fixture` | **PASS** — Phase 4 fixture scores unchanged |
| `pnpm ai:fixture` | **PASS** — Phase 5 AI fixtures unchanged |
| `pnpm x402:fixture` | **PASS** — Phase 7 payment fixtures unchanged |
| `pnpm ops:fixture` | **PASS** — offline ops auth/denylist/redaction |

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

- PRD mentions “protected operations page” / “audit execution dashboard” — implemented as **protected internal API** (no public admin UI), matching Phase 8 prompt constraints
- No heavy monitoring vendor SDK

## 40. Remaining Work

- Product-owner manual operational checklist
- Security review of operator surface
- Phase 9 deployment only after acceptance

## 41. Recommended Next Phase

**Do not recommend Phase 9** until product-owner operational review accepts Phase 8.

## 42. Git Status

After commit: clean tree on `master` with Phase 8 commit message  
`feat: implement phase 8 operations and abuse controls`.  
**No remote created. No `git push`.**  
Status remains **Implemented (automated) / Manual operational review pending** — not ACCEPTED.
