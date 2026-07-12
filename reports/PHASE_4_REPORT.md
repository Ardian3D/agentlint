# Phase 4 Report: Deterministic Audit Engine

## 1. Phase Status

| Field              | Value                                                                           |
| ------------------ | ------------------------------------------------------------------------------- |
| **Status**         | **Completed** (automated validation green; product-owner manual review pending) |
| **Date**           | 2026-07-12                                                                      |
| **Starting SHA**   | `f9a99d92958d672b75ed115c57542c99c59176c4`                                      |
| **Ending SHA**     | `b97b675d2ff01dd07565263917a7907d1814ebc8`                                      |
| **Engine version** | `audit-engine-v1`                                                               |
| **Score version**  | `score-v1.1` (calibrated; was `score-v1`)                                       |
| **PRD version**    | v1.1                                                                            |
| **Local branch**   | `master`                                                                        |

## 2. Objective

Implement the **deterministic audit engine**: orchestration, safe sampling via `createSafeHttpClient()`, check registry, findings catalog, pure scoring, immutable report snapshots, persistence, fixture runner, and architecture enforcement — **without** DeepSeek, x402, or public audit routes.

## 3. Starting Condition

- Phase 1–3 accepted (monorepo, persistence, Target Safety Guard, Safe HTTP).
- Phase 3 final closure commit present (`d888223` / docs `f9a99d9`).
- No public audit route, no DeepSeek, no x402, no git remote/push.

## 4. Architecture

```
packages/audit-engine/src/
  engine/       orchestrator, contracts, versions, state machine
  checks/       registry + transport/protocol/reliability/security/observability/documentation
  scoring/      pure score-v1.1 engine (weights, caps, grades)
  findings/     catalog, builder, stable keys, evidence helpers
  sampling/     plan (max 3), execute via SafeHttpClient, response inspection
  report/       snapshot builder, limitations, summary
  fixtures/     offline deterministic samples
  cli/          audit:fixture runner
  architecture/ no-direct-network scanner tests
```

Live outbound traffic uses **only** `createSafeHttpClient()`. Fixture mode injects in-memory samples (no network) for offline determinism.

## 5. Audit Lifecycle

1. Parse/normalize URL (credentials rejected).
2. Create/get target; create audit idempotently (`pending`).
3. Live pre-flight `TargetSafetyGuard.validate` → may `pending → rejected`.
4. `pending → running`.
5. Sample (max 3 GET) **outside** DB transactions.
6. Run check registry; score pure function.
7. Transaction: insert runs + findings + `running → completed`.
8. Finalize immutable report snapshot (`ReportPersistenceService`).
9. Known errors map to `failed` / `rejected` / `timed_out` without leaving `running`.

## 6. Safe HTTP Enforcement

- `createLiveSampleExecutor` → `createSafeHttpClient()` only.
- Architecture test forbids `fetch`/axios/undici/`node:http|https|net|tls`/`dns.*` in engine modules (Phase 3 safe-http/target-guard excluded).
- No test-factory import in production engine path.
- No `ALLOW_PRIVATE_TARGETS`.

## 7. Sampling Plan

| Decision            | Value                                                                         |
| ------------------- | ----------------------------------------------------------------------------- |
| Max samples         | **3** (PRD §11.4)                                                             |
| Methods             | GET only in Phase 4 default                                                   |
| Plan                | primary + reliability repeat + optional discovery OR third repeat             |
| Discovery allowlist | `/openapi.json`, `/swagger.json`, `/.well-known/agent.json` (only with hints) |
| Persistence         | metadata only — **no full body**                                              |

## 8. Deterministic Checks

| Check ID                                | Category              | Severity | Max Penalty | Evidence             |
| --------------------------------------- | --------------------- | -------- | ----------: | -------------------- |
| `http.reachable.v1`                     | reliability           | critical |          60 | error code           |
| `transport.https.enabled.v1`            | security_hygiene      | high     |          25 | scheme               |
| `transport.redirect.https_downgrade.v1` | security_hygiene      | critical |          30 | final protocol       |
| `http.content_type.present.v1`          | api_correctness       | medium   |           8 | sample index         |
| `http.content_type.match.v1`            | api_correctness       | high     |          15 | content-type vs kind |
| `response.json.valid.v1`                | api_correctness       | high     |          15 | sample index         |
| `http.status.success.v1`                | reliability           | high     |          25 | status code          |
| `http.status.consistent.v1`             | reliability           | medium   |          10 | status set           |
| `response.shape.consistent.v1`          | api_correctness       | medium   |          10 | root types           |
| `reliability.latency.v1`                | reliability           | medium   |          10 | median ms            |
| `response.error.machine_readable.v1`    | agent_usability       | low      |           5 | status/kind          |
| `security.secret_pattern.v1`            | security_hygiene      | critical |          30 | secret **type** only |
| `security.stack_trace.v1`               | security_hygiene      | high     |          15 | sample signal        |
| `security.internal_path.v1`             | security_hygiene      | medium   |          12 | sample signal        |
| `security.headers.v1`                   | security_hygiene      | low      |           3 | limitation only      |
| `observability.request_id.v1`           | agent_usability       | info     |           1 | informational        |
| `docs.openapi.hint.v1`                  | marketplace_readiness | low      |           8 | descriptor presence  |

## 9. Findings Catalog

Central `FINDING_CATALOG` with stable `checkId`, severity, default/max penalty, remediation. Finding keys: `<check-id>:<normalized-evidence-key>` (no UUIDs).

## 10. Scoring Model

### Formula

1. Each category starts at 100.
2. Unique `findingKey` penalties subtract from category (capped by template max).
3. Overall = weighted average using PRD weights.
4. Apply PRD score caps.
5. Clamp 0–100; grade via PRD thresholds.

### Category weights (PRD §12.1)

| Category              |      Weight |
| --------------------- | ----------: |
| Reliability           |          25 |
| API Correctness       |          20 |
| Security Hygiene      |          25 |
| Agent Usability       |          15 |
| Marketplace Readiness |          15 |
| Payment Readiness     | 0 (Phase 7) |

### Grade thresholds (PRD §12.2)

|  Score | Grade |
| -----: | ----- |
| 90–100 | A     |
|  80–89 | B     |
|  70–79 | C     |
|  50–69 | D     |
|   0–49 | F     |

### Caps (PRD §12.5)

- Critical finding → max 49
- ≥2 High → max 69
- Unreachable → max 40
- Invalid JSON expected → max 65
- Secret leak → max 39

### Duplicate / confidence

- Same `findingKey` penalizes once.
- Confidence is metadata only (not penalty scaling).

## 11. Persistence

Uses Phase 2 repositories: targets, audits (idempotent), runs, findings, reports. Completing audit + inserting children runs in a DB transaction **without** HTTP.

## 12. Immutable Report

`buildReportSnapshot` → `report-v1` Zod schema → `ReportPersistenceService.finalizeReport` (immutable).

## 13. Idempotency

`idempotencyKey` hashed; same key + fingerprint returns existing audit; conflict on fingerprint mismatch.

## 14. Re-Audit

New idempotency key → new audit row; previous completed audits unchanged; comparison service from Phase 2 still available.

## 15. Security and Privacy

- Bodies in-memory only.
- Secret scanner returns types, not values; evidence redacted via Phase 2 guard.
- External OpenAPI `$ref` not fetched.
- No destructive methods.

## 16. Fixtures

| Name                  | Purpose                        |
| --------------------- | ------------------------------ |
| `healthy_json`        | Stable 2xx JSON                |
| `invalid_json`        | JSON content-type, unparseable |
| `secret_leak`         | Secret pattern finding + cap   |
| `stack_trace`         | Debug/stack signal             |
| `inconsistent_status` | Status variance                |
| `unreachable`         | No successful sample           |

## 17. Tests Added

- Scoring unit tests (order independence, caps, grades).
- Secret scan tests (positive/negative/bounded).
- Fixture check + score determinism.
- Architecture no-direct-network.
- Orchestrator integration (Postgres + fixtures).
- Phase 3 security suites retained.

## 18. Exact Command Results

| Command                  | Exit Code | Result                                                                      |
| ------------------------ | --------: | --------------------------------------------------------------------------- |
| `pnpm lint`              |         0 | Pass                                                                        |
| `pnpm typecheck`         |         0 | Pass                                                                        |
| `pnpm test`              |         0 | Pass (audit-engine **107** unit + skipped integration without env in turbo) |
| `pnpm test:unit`         |         0 | Pass                                                                        |
| `pnpm test:integration`  |         0 | Pass (orchestrator **3** with DATABASE_URL)                                 |
| `pnpm test:security`     |         0 | Pass (Phase 3 suite)                                                        |
| `pnpm test:architecture` |         0 | Pass                                                                        |
| `pnpm test:engine`       |         0 | Pass                                                                        |
| `pnpm test:public-copy`  |         0 | PASS                                                                        |
| `pnpm format:check`      |         0 | Pass (after format)                                                         |
| `pnpm build`             |         0 | Pass                                                                        |
| `pnpm audit:fixture`     |         0 | Two runs per fixture deterministic                                          |

## 19. Fixture Results

| Fixture             | Score | Grade | Findings | Expected/Actual                             |
| ------------------- | ----: | ----- | -------: | ------------------------------------------- |
| healthy_json        |    99 | A     |        2 | High score, info/low only — **pass**        |
| invalid_json        |    65 | D     |        4 | JSON/content-type findings + cap — **pass** |
| secret_leak         |    39 | F     |        3 | Secret cap — **pass** (no raw secret)       |
| stack_trace         |    69 | D     |        4 | Stack + 500 status — **pass**               |
| inconsistent_status |    89 | B     |        4 | Status consistency — calibrated (was 97/A)  |
| unreachable         |    40 | F     |        2 | Unreachable cap — **pass**                  |

## 20. Manual Validation Status

**Pending product-owner manual review**

Checklist for product owner:

- [ ] Run `pnpm audit:fixture` and review JSON output
- [ ] Confirm healthy fixture score is sensible
- [ ] Confirm secret fixture never prints raw secrets
- [ ] Confirm re-audit with new key creates new audit id
- [ ] Confirm `/health` and `/ready` still green

## 21. Database Verification

- Migrations applied (`pnpm db:migrate`).
- Integration tests insert audits/runs/findings/reports against Postgres.
- Transaction rollback still covered by Phase 2 database suite.

## 22. Regression Results

| Layer                       | Result |
| --------------------------- | ------ |
| Phase 3 security tests      | Green  |
| Phase 2 persistence         | Green  |
| API health/ready foundation | Intact |
| Public-copy                 | PASS   |

## 23. Risk Register Changes

Update residual risk: deterministic outbound path exists; public route still absent (SSRF residual until Phase 6+ uses engine only).

## 24. Git Status

| Item   | Value                                                |
| ------ | ---------------------------------------------------- |
| Commit | `feat: implement phase 4 deterministic audit engine` |
| Remote | **None**                                             |
| Push   | **Not performed**                                    |

## 25. Known Issues

- Security-header and request-id checks are limited by SafeHttpClient safe header subset (documented as limitations/info).
- `payment_readiness` weight is 0 until Phase 7.
- Live public sampling still depends on SafeHttpClient public-IP policy (fixtures used offline).

## 26. Deviations from PRD

- OpenAPI: passive in-sample detection only; full schema validation deferred when document not in primary body.
- Listing AI checks deferred to Phase 5.
- x402 checks deferred to Phase 7.
- YAML OpenAPI not supported (JSON-only); limitation documented.

## 27. Blockers and Uncertainties

None blocking automated Phase 4 completion. Product-owner manual fixture review is required before recommending Phase 5.

## 28. Remaining Work

- Phase 5 DeepSeek enrichment (must not set score).
- Wire public audit HTTP routes only after product review.
- Ops metrics for block/score distributions.

## 29. Recommended Next Phase

**Do not start Phase 5 until product-owner completes manual fixture validation.**  
After acceptance: **Phase 5 — DeepSeek enrichment** (constrained, non-scoring).

---

# Phase 4 Final Closure Patch

## Patch status

| Field                           | Value                                  |
| ------------------------------- | -------------------------------------- |
| **Status**                      | **Completed** (automated)              |
| **Date**                        | 2026-07-12                             |
| **Commit**                      | `fix: close phase 4 audit engine gaps` |
| **Phase 5**                     | **Not started**                        |
| **Product-owner manual review** | **Pending**                            |

## Changes

### 1. Fixture / production boundary

- Production `DeterministicAuditRequest` is **strict** and rejects `fixtureName`.
- `AuditOrchestratorDeps` has **no** `sampleExecutor`.
- `AuditOrchestrator.create()` always uses empty hooks + live `createSafeHttpClient`.
- Fixture runner: `runDeterministicFixtureAudit` in `src/fixtures/` (CLI only; not package root).
- Test factory: `src/testing/` excluded from production `tsc` build.
- Architecture tests prove package root does not export fixture/test factories.

### 2. Concurrent idempotency

- Existing `pending`/`running` → return `inProgress: true` **without** re-sampling.
- Concurrent integration test: shared idempotency key; sample executor ≤ 3 calls; one audit id.
- Same key + different fingerprint → `IDEMPOTENCY_CONFLICT`.

### 3. Atomic completion + report

- Report snapshot built/validated **before** the write transaction.
- Single transaction: runs + findings + `markCompleted` + `finalizeReport({ tx })`.
- `ReportPersistenceService` accepts optional `tx` for nested transaction participation.
- Completed audit always has exactly one report (duplicate finalize rejected).

### 4. Query privacy

- `toPersistedDisplayUrl` strips query/fragment for target row, input snapshot, report display.
- Fingerprint may hash canonical full request URL without persisting query.
- Integration test: `?api_key=secret-value` never appears in result/report JSON.

### 5. Terminal status mapping

| Condition                  | Status                                    |
| -------------------------- | ----------------------------------------- |
| Private/blocked policy     | `rejected`                                |
| DNS/total timeout          | `timed_out` (`pending→running→timed_out`) |
| TLS / oversized / internal | `failed`                                  |

No coercion of `timed_out` → `rejected`.

### 6. Registry alignment

- **17** checks; includes dedicated `transport.redirect.https_downgrade.v1`.
- Frozen ID snapshot test in architecture suite.
- Report table matches source registry.

## Validation

| Command                                            | Result                                      |
| -------------------------------------------------- | ------------------------------------------- |
| `pnpm lint` / `typecheck` / `test`                 | Pass                                        |
| `pnpm test:unit` / `integration` / `security`      | Pass                                        |
| `pnpm test:architecture` / `test:engine`           | Pass                                        |
| `pnpm test:public-copy` / `format:check` / `build` | Pass                                        |
| `pnpm audit:fixture` (×2 each fixture)             | All `"deterministic": true`                 |
| audit-engine tests                                 | **127** (integration requires DATABASE_URL) |

## Confirmations

- No git remote / no push.
- Phase 5 not started.
- Manual product-owner review remains pending (`docs/internal/PHASE_4_MANUAL_TEST.md`).

---

# Phase 4 Manual Testing Environment Fix

## Status

| Field       | Value                                        |
| ----------- | -------------------------------------------- |
| **Status**  | **Completed**                                |
| **Date**    | 2026-07-12                                   |
| **Commit**  | `fix: load root environment for fixture CLI` |
| **Phase 5** | **Not started**                              |
| **Remote**  | **None** (local commit only; no push)        |

## Problem (product-owner manual testing)

`pnpm audit:fixture` failed with:

```text
DATABASE_URL is required for audit:fixture
```

even though the repository-root `.env` was present.

### Root cause

1. Script runs via `tsx src/cli/audit-fixture.ts` (plain tsx does not auto-load `.env`).
2. `pnpm --filter` can run the package script with cwd = `packages/audit-engine`.
3. CLI read `process.env.DATABASE_URL` / secrets **before** loading root `.env`.

## Fix

- Call existing `loadRootEnvFile()` from `@agentlint/config` **before** reading env vars.
- Resolve `DATABASE_URL` via `requireDatabaseUrl(..., { context: "audit:fixture" })` (fail closed, no hard-coded URL).
- Require `PERSISTENCE_HASH_SECRET` explicitly (removed previous hard-coded secret fallback).
- Hosting/shell `process.env` still wins over `.env` (default `loadRootEnvFile` behavior).
- Errors never print `DATABASE_URL` or secret values.
- Works from monorepo root and from `packages/audit-engine`.

### Files

| Path                                                         | Change                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------- |
| `packages/audit-engine/src/cli/load-fixture-cli-env.ts`      | New helper: load root env + fail-closed required vars           |
| `packages/audit-engine/src/cli/audit-fixture.ts`             | Use `loadFixtureCliEnv()` before DB work                        |
| `packages/audit-engine/src/cli/load-fixture-cli-env.test.ts` | Unit tests for discovery, priority, fail-closed, no secret leak |
| `docs/internal/PHASE_4_MANUAL_TEST.md`                       | Document root `.env` loading for fixture CLI                    |

## Tests covered

- Root `.env` found when cwd/startDir is under `packages/audit-engine`.
- Existing `process.env` is not overwritten by `.env`.
- Missing `DATABASE_URL` fails closed with clear error.
- Missing / empty `PERSISTENCE_HASH_SECRET` fails closed.
- Secret and connection-string values do not appear in error messages.
- No hard-coded `DATABASE_URL` fallback.

## Non-goals (unchanged)

- Audit scoring (at time of env fix), fixture result semantics, database schema, network policy.
- No public fixture endpoint.
- Phase 5 not started.

## Validation (re-run after fix)

| Command                  | Expected                                 |
| ------------------------ | ---------------------------------------- |
| `pnpm lint`              | Pass                                     |
| `pnpm typecheck`         | Pass                                     |
| `pnpm test`              | Pass                                     |
| `pnpm test:engine`       | Pass                                     |
| `pnpm test:architecture` | Pass                                     |
| `pnpm test:security`     | Pass                                     |
| `pnpm test:public-copy`  | Pass                                     |
| `pnpm format:check`      | Pass                                     |
| `pnpm build`             | Pass                                     |
| `pnpm audit:fixture`     | Pass (from root; deterministic fixtures) |

---

# Product-owner scoring calibration

## Status

| Field              | Value                                          |
| ------------------ | ---------------------------------------------- |
| **Status**         | **Completed**                                  |
| **Date**           | 2026-07-12                                     |
| **Commit**         | `fix: calibrate inconsistent response scoring` |
| **Score version**  | `score-v1` → **`score-v1.1`**                  |
| **Engine version** | `audit-engine-v1` (unchanged)                  |
| **Phase 5**        | **Not started**                                |
| **Remote**         | **None** (local commit only; no push)          |

## Product-owner review (fixtures)

| Fixture             | Score / grade | PO decision                                  |
| ------------------- | ------------- | -------------------------------------------- |
| healthy_json        | 99/A          | accepted                                     |
| invalid_json        | 65/D          | accepted                                     |
| secret_leak         | 39/F          | accepted                                     |
| stack_trace         | 69/D          | accepted                                     |
| unreachable         | 40/F          | accepted                                     |
| inconsistent_status | **97/A**      | **rejected** — unrealistic for mixed 2xx/5xx |

## Problem

`http.status.consistent.v1` fired with finding key `http.status.consistent.v1:status_set`, but the **penalty (8) alone** left the weighted score at **97/A**. Grade A means “launch ready with minor or no issues” (PRD §12.2), which does not fit an API that returns inconsistent status codes (including 5xx).

## Fix (score-v1.1)

Deterministic, non-AI calibration:

1. **Cap `status_inconsistent_max_89`** when any `http.status.consistent.v1` finding is present → maximum grade **B**.
2. **Cap `status_inconsistent_severe_max_79`** when that finding has severity `high` (repeated 5xx **or** success ratio &lt; 50%) → maximum grade **C**.
3. Check still emits stable key `http.status.consistent.v1:status_set`; severity/penalty escalate only for severe mixes.
4. Existing PRD caps unchanged: critical 49, two high 69, unreachable 40, invalid JSON 65, secret 39.
5. Engine version **not** bumped (score-model-only change).

### Before / after — inconsistent_status

|               |                      Before (score-v1) |           After (score-v1.1) |
| ------------- | -------------------------------------: | ---------------------------: |
| Overall score |                                     97 |                       **89** |
| Grade         |                                      A |                        **B** |
| Finding key   | `http.status.consistent.v1:status_set` |                         same |
| Caps applied  |                      (none for status) | `status_inconsistent_max_89` |

### Regression targets (other fixtures)

| Fixture             | Target after calibration |
| ------------------- | ------------------------ |
| healthy_json        | ~99/A (unchanged)        |
| invalid_json        | ~65/D (unchanged)        |
| secret_leak         | ≤39/F (unchanged)        |
| stack_trace         | ~69/D (unchanged)        |
| unreachable         | ≤40/F (unchanged)        |
| inconsistent_status | **not A**; ideally **B** |

## Tests

- Mixed 2xx + 5xx cannot be grade A.
- Status inconsistency applies documented penalty + max-B cap.
- Stable 2xx samples are not status-capped.
- Input order does not change score.
- Critical / secret / unreachable caps still apply.
- Fixture runner remains deterministic; `inconsistent_status` expects grade B.

## Non-goals

- No AI scoring.
- No random scoring.
- No public audit route / Phase 5.
- No engine version change.

## Validation

| Command                                                          | Expected                                              |
| ---------------------------------------------------------------- | ----------------------------------------------------- |
| `pnpm lint` / `typecheck` / `test`                               | Pass                                                  |
| `pnpm test:engine` / `architecture` / `security` / `integration` | Pass                                                  |
| `pnpm test:public-copy` / `format:check` / `build`               | Pass                                                  |
| `pnpm audit:fixture`                                             | inconsistent_status grade B; others regression-stable |
