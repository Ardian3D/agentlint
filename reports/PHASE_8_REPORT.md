# Phase 8 Report: Operations, Analytics, and Abuse Controls

## 1. Phase Status

| Field                         | Value                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------- |
| **Status**                    | **ACCEPTED** — product-owner operational + security review complete (2026-07-15) |
| **Starting SHA**              | `4504816706aaeeb49d835e9622624f3e71ba8150`                                       |
| **Implementation ending SHA** | `5c4f4b9daeffa790458cf40557ba85bc79c39ef5`                                       |
| **Final accepted source SHA** | `dfd0894334282e2f21109ee77000c87f270144a8`                                       |
| **Product-owner acceptance**  | 2026-07-15                                                                       |
| **Security acceptance**       | 2026-07-15                                                                       |
| **Phase 7**                   | **ACCEPTED** (2026-07-15)                                                        |
| **Phase 9**                   | **Not started** in this acceptance work                                          |

Manual checklist: `docs/internal/PHASE_8_MANUAL_TEST.md` (items 1–52 **PASS**).

## 2. Starting SHA

`4504816706aaeeb49d835e9622624f3e71ba8150` — `docs: accept phase 7 testnet payment review`

## 3. Ending SHA

Implementation security-closure SHA: `5c4f4b9daeffa790458cf40557ba85bc79c39ef5` — `fix: close phase 8 operations security gaps`

Prior feature commit: `e3b84eb77b5f22cc3b2e387aab5c1a7580abd9be` — `feat: implement phase 8 operations and abuse controls`

**Final accepted source SHA (includes post-closure product correctness + AI UX):**  
`dfd0894334282e2f21109ee77000c87f270144a8` — `feat: add pending AI advisory experience`

Related accepted fixes on the path to acceptance (not re-opened here):

- Endpoint readiness vs response hygiene (report hero)
- Live DeepSeek advisory completion (parser/timeout/token bounds)
- Pending AI advisory loader + client polling (GET report only; no DeepSeek from browser)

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

`/internal/v1/operations/*` — status, controls, metrics, diagnostics, economics, audit-costs, denylist, retention, alerts, events.
CLI: `pnpm ops:metrics`, `pnpm ops:economics`, `pnpm ops:fixture`.
**No public admin dashboard** (accepted MVP deviation: protected API + CLI instead of browser ops page).

## 15. Operator Authentication

`OPERATOR_TOKEN` secure formats only: **64 hex chars** (32 random bytes) **or** ≥43 base64url chars of 32 random bytes. Rejects weak/repeated/placeholder values. Bearer only; constant-time hash compare; 404 anti-enumeration (including rate-limited invalid attempts); disabled by default when unset.

## 16. Operator Audit Events

Table `operator_events` append-only; control/denylist/retention events with safe before/after.

## 17. Structured Logging

Expanded pino redact paths + `assertNoSecretLeakage` unit sentinels.

## 18. Metrics

Protected JSON + optional Prometheus; active alert counts by safe type; no high-cardinality target/IP/handle labels. Cost-per-audit is **not** on the public surface — see economics endpoints (§21 / §14).

## 19. Analytics

Aggregate funnel counts from DB + queue depths (see `docs/ANALYTICS.md`).

## 20. Payment Analytics

Payment intents by status; settled with/without audit counts; testnet amount groups labeled **TESTNET ONLY** (not fiat revenue).

## 21. AI Cost Analytics

Token sums; estimated cost only when finite stored values exist.
**Cost per completed audit** (nullable when unknown) via protected:

- `GET /internal/v1/operations/economics`
- `GET /internal/v1/operations/audit-costs` (hashed `operationRef`, no UUID/handle/URL/wallet)

CLI: `pnpm ops:economics` / `pnpm ops:metrics` (require operator config; redact sensitive fields).

## 22. Failure Diagnostics

Protected `/diagnostics` with id/handle **prefixes** and safe error codes only.

## 23. Alerts

Vendor-neutral **threshold evaluator** (`AlertEvaluator`) — **no monitoring vendor SDK**.

- Thresholds validated at startup (queue depth, oldest queued age, audit/AI failure rates, SSRF/target-safety surge, settlement pending age, manual_review count, settled-without-audit, worker heartbeat age, retention failure)
- **Redis-backed cooldown/dedup** across API instances; repeats only after cooldown or meaningful state change; resolved events may emit once
- **Safe alert codes only** — no target URLs, wallets, handles, tx hashes, or request IDs
- **Active alert counts** on protected `/status` and `/metrics`
- Default sink: structured safe logs + operator events where appropriate
- `POST /internal/v1/operations/alerts/evaluate` for a single evaluation pass
- Evaluator failure must not crash public request processing

## 24. Health and Readiness

- `GET /health` — process liveness (unchanged contract)
- `GET /ready` — config + postgres + redis + **authoritative operational controls loadable**
  - Control DB/schema load failure → **not ready**
  - Intentional intake/execution pause → **still ready**; does not mark process unhealthy
  - `operationalMode`: `normal` | `intake_paused` | `execution_paused` | `maintenance`
  - Operator surface disabled (absent token) may remain informational; public app can still be ready when controls load
  - Does not expose maintenance secrets or internal DB details

## 25. Worker Heartbeats

Redis keys `agentlint:worker:heartbeat:<workerType>:<instance>` (TTL 60s), instance-safe, no hostnames/secrets — safe worker type + timestamp only. Visible on protected `/status` with `stale` / `ageMs`.

| workerType               | Coverage                        |
| ------------------------ | ------------------------------- |
| `audit_queue`            | Audit job worker loop           |
| `audit_orphan_recovery`  | Orphan recovery path            |
| `payment_reconciliation` | Payment reconcile worker        |
| `settled_audit_recovery` | Settled-without-audit recovery  |
| `alert_evaluator`        | Alert evaluation loop           |
| `retention_run`          | Optional while retention active |

## 26. Retention Policy

See `docs/RETENTION.md` — terminal audits 90d, usage 90d, operator events 180d; never payment ledger, pending/running, payment-linked audits, controls, or denylist.

## 27. Retention Implementation

`RetentionService` via protected internal routes:

- Dry-run remains **mutation-free** for business rows
- Apply requires body `{ "confirm": "APPLY_RETENTION" }` (missing/invalid → reject)
- Postgres **advisory lock** (single-run authority; concurrent apply → one winner)
- **Oldest eligible rows first**
- Bounded transaction per table/batch; **hard cap**; **maximum runtime**
- Operator event records **counts only** (no raw deleted records)
- Never deletes payment intents/events, settled-unattached ops, current controls, denylist, or recovery-critical state

## 28. Backup and Recovery Guidance

Documented in `docs/OPERATIONS.md` (implemented app recovery vs deployment guidance vs manual rotation). Does **not** claim scheduled backups are preconfigured.

## 29. Privacy Review

No raw IP analytics storage; hashed rate-limit subjects; metrics redaction guard; denylist public responses omit rule details; economics rows use hashed refs only.

## 30. Database Changes

Migration `0006_operations_controls.sql`: `operational_controls`, `target_denylist`, `operator_events`.

## 31. Fixtures

`pnpm ops:fixture` → **40** deterministic offline cases (no internet, no live wallet, no real credentials, no non-fixture retention deletion). Coverage includes:

- controls normal / free & paid intake pause / execution pause / resume-once
- payment submitted before pause; settled while execution paused
- denylist (exact, suffix, default-port origin, IDNA); newly denied queued target
- per-IP / per-target quota; global / per-host concurrency; stale lease recovery
- Redis limiter unavailable; operator auth missing/invalid/weak/duplicate header
- CAS conflict; multi-instance control visibility
- metrics / per-audit economics privacy; log leakage sentinel
- alert threshold + dedup; stale worker heartbeat; readiness control load failure
- retention dry-run / confirmation rejection / bounded apply policy
- active & payment-linked audit preservation; controls survive restart; Redis loss recovery
- Phase 7 settlement recovery regression; settled payment creates at most one audit

## 32. Tests Added

**Original Phase 8 + security closure:**

- `operator-auth.unit.test.ts` — strong token formats, weak/placeholder reject, malformed/duplicate auth
- `denylist-match.unit.test.ts` — normalization, suffix boundary, ports/IDNA
- `concurrency-lease.unit.test.ts` — multi-manager shared Redis capacity / race / stale lease
- `controls-multi-instance.integration.test.ts` — two services, shared Postgres, immediate pause visibility
- `alert-evaluator.unit.test.ts` — threshold, cooldown dedup across instances
- `operations.integration.test.ts` — economics privacy, retention confirm, pause paths, operator surface
- `logger.unit.test.ts` — secret leakage sentinels
- `architecture/phase8-boundary.test.ts` — web has no operator token / internal ops client
- Heartbeat / readiness control-load behavior covered via app ready path and ops integration/fixture policies

`pnpm test:operations` → **47** tests (closure validation).

## 33. Exact Command Results

**Authoritative results: Phase 8 Operations Security and Acceptance Closure** (implementation commit `5c4f4b9daeffa790458cf40557ba85bc79c39ef5`). Local workspace; Docker Postgres/Redis available. Full suite executed for closure; this table is the final record (not the earlier pre-closure pass).

| Command                       | Result                              |
| ----------------------------- | ----------------------------------- |
| `docker compose up -d` / `ps` | **PASS** (postgres + redis healthy) |
| `pnpm db:migrate`             | **PASS** (7 SQL migrations)         |
| `pnpm lint`                   | **PASS**                            |
| `pnpm typecheck`              | **PASS**                            |
| `pnpm test`                   | **PASS**                            |
| `pnpm test:unit`              | **PASS**                            |
| `pnpm test:integration`       | **PASS**                            |
| `pnpm test:security`          | **PASS** (87)                       |
| `pnpm test:architecture`      | **PASS**                            |
| `pnpm test:engine`            | **PASS**                            |
| `pnpm test:ai`                | **PASS** (100)                      |
| `pnpm test:web`               | **PASS** (91)                       |
| `pnpm test:api`               | **PASS** (144)                      |
| `pnpm test:e2e`               | **PASS** (46)                       |
| `pnpm test:accessibility`     | **PASS** (5)                        |
| `pnpm test:payments`          | **PASS** (74)                       |
| `pnpm test:operations`        | **PASS** (47)                       |
| `pnpm test:public-copy`       | **PASS**                            |
| `pnpm format:check`           | **PASS**                            |
| `pnpm build`                  | **PASS**                            |
| `pnpm audit:fixture`          | **PASS** (Phase 4 scores unchanged) |
| `pnpm ai:fixture`             | **PASS** (16)                       |
| `pnpm x402:fixture`           | **PASS** (43)                       |
| `pnpm ops:fixture`            | **PASS** (**40** cases)             |

Notes:

- No live payment; no external target scan; no non-fixture retention apply.
- No public admin/metrics routes.
- Health/readiness remain `/health` and `/ready`.
- Phase 8 **ACCEPTED** (2026-07-15) after product-owner + security manual review.

## 34. Phase 4–7 Regression

**Green:** `audit:fixture`, `ai:fixture`, `x402:fixture`, `test:payments`, `test:engine`, `test:web`, `test:e2e`, `test:public-copy`, architecture boundaries. Scores/fixtures unchanged under closure validation.

## 35. Security Review

**ACCEPTED (2026-07-15).** Automated closure + manual operator-auth, controls CAS, denylist/SSRF, quotas, heartbeats/alerts, economics privacy, retention dry-run (no destructive apply on shared data), public surface hygiene. Control-cache bypass on gates; multi-instance pause; concurrency leases; operator token hardening + 404 anti-enum; no public metrics; token not in web; payment pause isolation.

## 36. Manual Review Status

**ACCEPTED** — `docs/internal/PHASE_8_MANUAL_TEST.md` items 1–52 **PASS** (2026-07-15).  
Final accepted source SHA: `dfd0894334282e2f21109ee77000c87f270144a8`.  
Phase 9 **not started**.

## 37. Risks and Residual Risks

R-030 operator token; R-031 pause misconfiguration; residual alert threshold tuning; retention still hard-delete only (no soft-expire visibility). See `docs/RISK_REGISTER.md`.

## 38. Known Issues

- Prometheus format is minimal text (not a full client library)
- Retention does not soft-expire report visibility (hard delete only eligible terminal audits without payment FK)
- Operator surface is **protected HTTP API + CLI** (`pnpm ops:metrics`, `pnpm ops:economics`, `pnpm ops:fixture`) — not a browser admin UI (accepted MVP deviation)
- Manual operational + security checklist **complete and ACCEPTED** (2026-07-15)

## 39. Deviations from PRD

**Accepted product-owner deviation (MVP):**

> Protected internal API + operator CLI is used instead of a browser operations page for the MVP to avoid introducing a new browser admin-auth surface.

- PRD “protected operations page” / “audit execution dashboard” → `/internal/v1/operations/*` + `pnpm ops:metrics` / `pnpm ops:economics`
- Cost-per-audit is visible via protected `/economics` and `/audit-costs` (not a browser dashboard)
- Alerts: threshold evaluator + structured logs / operator events (no vendor SDK)
- Heartbeats expanded beyond audit queue alone
- Retention hardened with confirm + advisory lock + bounds
- `ops:fixture` = **40** offline cases
- Do not claim full PRD browser-dashboard conformance without this deviation
- Phase 8 is **ACCEPTED** as of 2026-07-15 with the protected API + CLI MVP deviation

## 40. Remaining Work

- Phase 9 deployment / production packaging (not started in this acceptance)
- Optional residual: Prometheus client library polish; soft-expire visibility for retention

## 41. Recommended Next Phase

**Phase 9** may begin after this acceptance when the product owner schedules it.  
**Phase 9 was not started** in the documentation acceptance commit.

## 42. Git Status

Final accepted source: `dfd0894334282e2f21109ee77000c87f270144a8` — `feat: add pending AI advisory experience`.  
Implementation security-closure: `5c4f4b9daeffa790458cf40557ba85bc79c39ef5`.  
Documentation acceptance commit: `docs: accept phase 8 operational review`.  
**No `git push` in this work. Phase 9 not started.**  
Status: **ACCEPTED** (2026-07-15).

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

`audit_queue`, `audit_orphan_recovery`, `payment_reconciliation`, `settled_audit_recovery`, `alert_evaluator`, optional `retention_run`.

### Readiness

Authoritative controls must load; load failure → not ready; intentional pause remains ready with `operationalMode` (`normal` | `intake_paused` | `execution_paused` | `maintenance`).

### Retention hardening

`confirm: APPLY_RETENTION`; advisory lock; oldest-first; bounded transaction batches; hard cap; maximum runtime.

### Ops fixture count

`pnpm ops:fixture` → **40** offline cases (controls, pause/resume, denylist, quotas, concurrency, auth, economics privacy, alerts, heartbeats, readiness, retention, recovery).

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

`docs/internal/PHASE_8_MANUAL_TEST.md` — **complete**. Product-owner + security sign-off **ACCEPTED** 2026-07-15.  
**Status: ACCEPTED.**

---

## Cross-phase product correctness: readiness vs hygiene

**Problem (manual paid review):** Clean 404/500 targets scored ~96 / Grade A with the circular score hero primary, implying readiness while the endpoint was unavailable.

**Root cause:** score-v1.1 applies `http.status.success.v1` defaultPenalty **15** on reliability only → weighted overall remains ~96 (Grade A). Grade measures implementation hygiene, not availability. UI presented grade as the primary conclusion.

**Fix (no score model bump):**

- Deterministic `endpointOutcome` + `readinessVerdict` (`packages/shared` mapper)
- Additive snapshot fields; public DTO + status extras; legacy derive at read time
- Report hero: verdict primary; **Response hygiene** label when not ready
- Status-specific finding copy for non-success HTTP
- AI forbidden fields for verdict/outcome/score
- score-v1.1 / Phase 4 fixture scores **unchanged**

**Commit message:** `fix: distinguish endpoint readiness from response hygiene`

Manual checklist items 42–52 verified **PASS** on 2026-07-15 (fixtures + live completed report hero `NOT READY` / Response hygiene secondary / completed AI advisory). Phase 8 **ACCEPTED**.

---

## Final manual product-owner and security acceptance (2026-07-15)

| Area                                                                            | Result                                                                         |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Pre-flight (branch master, clean tree at source HEAD, API/web/pg/redis/workers) | PASS                                                                           |
| Operator auth (missing/wrong/malformed/valid; public isolation; no token leak)  | PASS                                                                           |
| Controls CAS + free/paid/exec/AI gates + restore                                | PASS                                                                           |
| Quotas, denylist, SSRF                                                          | PASS                                                                           |
| Heartbeats, readiness, alerts (dedupe, no secrets)                              | PASS                                                                           |
| Economics / diagnostics privacy                                                 | PASS                                                                           |
| Retention dry-run + confirm required; no destructive apply on shared data       | PASS                                                                           |
| Public product + report hero + AI pending/completed UX                          | PASS                                                                           |
| Security regression (bundle/DTO/logs/SSRF/internal routes)                      | PASS                                                                           |
| Restoration                                                                     | PASS — controls open, denylist empty, no payment, no push, Phase 9 not started |

**Final accepted source SHA:** `dfd0894334282e2f21109ee77000c87f270144a8`  
**Evidence:** `docs/internal/PHASE_8_MANUAL_TEST.md`; harness 32/32; `ops:fixture` 40; `test:operations` 47; security 87; public-copy; web 112; e2e report-fixture + visual-review 19.
