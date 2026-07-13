# Phase 6 Report: Web Product and Public Reports

## 1. Phase Status

| Field                            | Value                                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Status**                       | **ACCEPTED** — product-owner manual functional + visual review complete (**2026-07-14**)                        |
| **Date**                         | 2026-07-14 (sign-off); automated implementation closure 2026-07-13                                              |
| **Starting SHA**                 | `208ab8c22fa1c38ba48377aaa7fddebc9f36f9cd` (`docs: accept phase 5 manual ai review`)                            |
| **Ending SHA**                   | `6fa372115264e14f1bf55ebc3e27397aa2ec4476` — `fix: recover orphaned phase 6 audit jobs`                         |
| **Public API version**           | `/api/v1` (`POST/GET /api/v1/audits`, `GET /api/v1/reports/:publicHandle`)                                      |
| **Public report schema version** | `public-report-v1`                                                                                              |
| **Public status schema version** | `public-audit-status-v1`                                                                                        |
| **Score / engine versions**      | `score-v1` / `audit-engine-v1` (unchanged from Phase 4)                                                         |
| **PRD version**                  | v1.1                                                                                                            |
| **Local branch**                 | `master`                                                                                                        |
| **Migrations (closure)**         | `0000_mushy_kree`, `0001_ai_enrichment_lease`, `0002_ai_enrichment_attempt_updated`, `0003_audit_public_handle` |

## 2. Objective

Build the production web product end-to-end for:

1. Submitting public passive audits
2. Monitoring audit status
3. Reading unlisted/public reports with safe share links
4. Read-time composition of immutable deterministic results + optional AI guidance

Without payment (x402), wallets, blockchain, complex auth, admin dashboards, or Phase 7 scope.

## 3. Starting Condition

- Phases 1–5 accepted; Phase 5 sign-off at `208ab8c`.
- Phase 4 fixture scores locked:
  - healthy_json 99/A
  - invalid_json 65/D
  - secret_leak 39/F
  - stack_trace 69/D
  - inconsistent_status 89/B
  - unreachable 40/F
- Phase 5 invariants: AI does not change score, grade, findings, or `report_json`; AI optional; read-time composition deferred to Phase 6.
- Working tree clean at start; no remote; no push; Docker volumes retained.

## 4. Architecture

```text
Browser (apps/web Next.js 16)
  → POST /api/v1/audits
  → GET  /api/v1/audits/:publicHandle
  → GET  /api/v1/reports/:publicHandle

apps/api (Express)
  → PublicAuditApplicationService
  → RateLimiter (Redis, hashed subjects)
  → AuditOrchestrator.prepare()        // pending + publicHandle
  → AuditJobQueue (Redis list)         // bounded worker
  → AuditOrchestrator.executePrepared()
  → optional AiEnrichmentService       // non-blocking after completed
  → PublicReportReadService            // read-time composition only
```

Boundaries enforced by architecture tests:

- Web does not import `@agentlint/database` or `@agentlint/audit-engine`.
- Public routes do not call `AuditOrchestrator` or AI provider directly.
- No public AI mutation route; no fixture mode on public API.
- Report read model does not write `report_json`.
- Phase 1 x402 spike is compile-only and not imported by `app`/`server`.

## 5. Web Routes

| Path                          | Purpose                                                         |
| ----------------------------- | --------------------------------------------------------------- |
| `/`                           | Landing page (hero, how it works, checks, safety, preview, CTA) |
| `/audit`                      | Full audit form                                                 |
| `/audits/[publicHandle]`      | Status polling page                                             |
| `/reports/[publicHandle]`     | Public/unlisted report page                                     |
| `/api/health`                 | Web process health                                              |
| `error.tsx` / `not-found.tsx` | Safe error / 404 surfaces                                       |

## 6. API Routes

| Method | Path                            | Behavior                                                       |
| ------ | ------------------------------- | -------------------------------------------------------------- |
| `POST` | `/api/v1/audits`                | Create audit (202 processing; 200 idempotent completed replay) |
| `GET`  | `/api/v1/audits/:publicHandle`  | Status polling DTO                                             |
| `GET`  | `/api/v1/reports/:publicHandle` | Public report DTO                                              |
| `GET`  | `/health`                       | Process health                                                 |
| `GET`  | `/ready`                        | Dependency readiness                                           |

Strict Zod body; forbidden keys (`fixtureName`, `reportJson`, AI output, private flags) rejected before parse.

## 7. Audit Submission

Form fields: public URL (required), optional service name/description, consent checkbox.

Client validation (UX only): required, scheme, credentials, length.  
Server is security authority: `parseTargetUrl` + Target Safety Guard + rate limits.

States: idle → validating → submitting → accepted | rejected | rate_limited | server_error.

## 8. Execution Model

1. `prepare()` creates pending audit + opaque `public_handle` without holding HTTP open for network sampling.
2. Production job schema is **`audit-job-v2`**: safe identifiers only
   (`schemaVersion`, `auditId`, `attempt`, `enqueuedAt`, optional `requestId`).
   **Never** request URL, query, body, credentials, or free-text service fields.
3. Worker loads audit + `audit_targets.normalized_url` from DB, claims with lease, runs `executePrepared()` with bounded retries; no permanent running state design.
4. DB transaction is not held across outbound target HTTP.
5. Optional AI starts only after deterministic completion when `AI_ENRICHMENT_ENABLED=true`.
6. After full Redis data loss, a bounded age-gated DB recovery sweep re-enqueues orphan `pending` audits (identifiers only) with atomic recovery claims.

Tradeoff: short async delay vs synchronous MVP; HTTP remains bounded and crash-aware.

## 9. Audit Status Polling

Product statuses: `processing | completed | failed | rejected | timed_out`.

Client polling: initial ~1.5s, backoff up to 8s, max ~80 attempts; stops on terminal status and unmount; does not re-create audits or re-trigger AI.

## 10. Public Handle and Visibility

- Migration `0003_audit_public_handle`: NOT NULL unique `audits.public_handle`.
- 128-bit URL-safe randomness (`generatePublicHandle`).
- Report `public_slug` aligned to handle on finalize.
- Default visibility `unlisted`; `private` → public route 404; no searchable directory.
- Logs use handle **prefix** only.

## 11. Public Report Read Model

`PublicReportView` (`schemaVersion: "public-report-v1"`):

- Safe target display + hostname
- Deterministic score/grade/breakdown or null while processing
- Public findings (no penalty / row IDs)
- Limitations + sampling summary
- AI block: `not_requested | pending | completed | failed | skipped`

Never exposes: internal audit UUID, DB ids, stacks, raw bodies, raw evidence secrets, idempotency hashes, claim leases, provider errors, raw prompts, payment tokens.

## 12. Deterministic and AI Composition

1. Load audit by `public_handle`
2. Load immutable `report_json` when completed
3. Load optional AI enrichment row
4. Compose DTO — **no writes** to `report_json`
5. AI labeled advisory / non-scoring in UI presentation mapping

## 13. Landing Page

Sections implemented: hero + CTA, how it works, what is checked, safety, example report preview, limitations/trust, final CTA. Public copy passes `pnpm test:public-copy` (no competition language).

## 14. Report Page

Header (safe target, date, score, grade, status), score overview with deterministic statement, findings, limitations, AI guidance (separated), share copy, footer trust statement.

Presentation mapping: severity `info` as optional improvement; “affected endpoint” wording; technical `findingKey` in expandable details only.

## 15. Error and Terminal States

| State     | User message intent                                        |
| --------- | ---------------------------------------------------------- |
| Rejected  | Target cannot be audited under public-target safety policy |
| Timed out | Audit did not complete within the safe time limit          |
| Failed    | Audit could not be completed; no unsafe retry              |

No internal stack traces on public surfaces.

## 16. Rate Limiting

Redis counters with hashed subjects:

| Scope                      | Default      |
| -------------------------- | ------------ |
| Audit create / IP          | 10 / hour    |
| Audit create / target host | 5 / hour     |
| Status poll                | 60 / minute  |
| Report read                | 120 / minute |

**Split failure policy when Redis limiter is unavailable:**

| Path                  | Behavior                                                                           |
| --------------------- | ---------------------------------------------------------------------------------- |
| `POST /api/v1/audits` | **Fail-closed** → HTTP **503** `RATE_LIMIT_UNAVAILABLE`; no prepare/enqueue/target |
| Status / report reads | **Fail-open** (documented); continue serving with no-store/noindex                 |

`Retry-After` on 429 (and create 503 when applicable). `TRUST_PROXY` explicit; arbitrary `X-Forwarded-For` ignored when false. Never expose raw Redis errors.

## 17. Security Headers

Web: CSP, nosniff, referrer policy, permissions policy, frame deny, HSTS (prod), `noindex` on `/reports/*` and `/audits/*`.

API: Helmet + nosniff + frame deny; status/report responses `Cache-Control: no-store` / private and `X-Robots-Tag: noindex, nofollow`.

## 18. Privacy and Logging

Structured logs with request ID; handle prefix only; no raw query strings, full bodies, full report JSON, AI payloads, full share tokens, or API keys in product logs.

## 19. Accessibility

Semantic landmarks/headings, labeled controls, focus-visible styles, ARIA live status, score/grade as text (not color alone). Playwright accessibility baseline green.

## 20. Responsive Design

Mobile (~360px), tablet, desktop layouts; long URLs break safely; flexible score cards.

## 21. Fixtures

- Offline Phase 4 fixtures still via `pnpm audit:fixture` only (not public API).
- Offline Phase 5 AI fixtures via `pnpm ai:fixture`.
- Public API never accepts `fixtureName` or report snapshots.
- E2E report presentation uses an in-browser fixture page, not production fixture mode.

## 22. Tests Added

| Area             | Coverage                                                                       |
| ---------------- | ------------------------------------------------------------------------------ |
| API integration  | POST validation, idempotency, status, report redaction, private 404, body size |
| API unit         | rate limit, public report read model                                           |
| API architecture | Phase 6 boundaries (no x402 routes, no fixtures, no public AI mutation)        |
| Web unit         | URL validation, polling                                                        |
| Web e2e          | landing, form keyboard, report presentation                                    |
| Web a11y         | landmarks, form error association                                              |
| Shared           | public presentation helpers, `public-report-v1` schemas                        |
| Database         | `generatePublicHandle` unit tests                                              |
| AI isolation     | updated for server-side orchestration without public enrich route              |

Isolated test DB: `agentlint_api_test` (avoids TRUNCATE races with `agentlint_test`).

## 23. Exact Command Results

| Command                   | Exit Code | Result                                      |
| ------------------------- | --------- | ------------------------------------------- |
| `pnpm lint`               | 0         | Pass                                        |
| `pnpm typecheck`          | 0         | Pass                                        |
| `pnpm test`               | 0         | Pass                                        |
| `pnpm test:integration`   | 0         | Pass                                        |
| `pnpm test:security`      | 0         | Pass                                        |
| `pnpm test:architecture`  | 0         | Pass                                        |
| `pnpm test:engine`        | 0         | Pass                                        |
| `pnpm test:ai`            | 0         | Pass                                        |
| `pnpm test:web`           | 0         | Pass (9 tests)                              |
| `pnpm test:api`           | 0         | Pass (29 tests)                             |
| `pnpm test:e2e`           | 0         | Pass (5 tests)                              |
| `pnpm test:accessibility` | 0         | Pass (2 tests)                              |
| `pnpm test:public-copy`   | 0         | Pass (18 files scanned)                     |
| `pnpm format:check`       | 0         | Pass                                        |
| `pnpm build`              | 0         | Pass                                        |
| `pnpm audit:fixture`      | 0         | Phase 4 scores locked (see §26)             |
| `GET /health`             | 200       | `status: ok`                                |
| `GET /ready`              | 200       | `status: ready` (postgres + redis + config) |

## 24. API Test Matrix

| Case                                   | Result |
| -------------------------------------- | ------ |
| Valid public URL → 202 + opaque handle | Pass   |
| Invalid URL → 400                      | Pass   |
| Credentialed URL rejected              | Pass   |
| `fixtureName` rejected                 | Pass   |
| Report snapshot rejected               | Pass   |
| AI output injection rejected           | Pass   |
| Idempotency-Key reuse same handle      | Pass   |
| Body size limit                        | Pass   |
| Status by handle                       | Pass   |
| Report without secrets/internal ids    | Pass   |
| Unknown handle → 404                   | Pass   |
| Private report → 404                   | Pass   |

## 25. Browser Test Matrix

| Case                                                        | Result |
| ----------------------------------------------------------- | ------ |
| Landing identity + sections                                 | Pass   |
| Forbidden competition terms absent                          | Pass   |
| Form keyboard focus + validation error                      | Pass   |
| Accessibility landmarks + labeled controls                  | Pass   |
| Form error associated (role=alert in form)                  | Pass   |
| Report fixture: score, findings, limitations, AI separation | Pass   |

## 26. Phase 4 Score Regression

| Fixture             | Score | Grade | Deterministic |
| ------------------- | ----- | ----- | ------------- |
| healthy_json        | 99    | A     | true          |
| invalid_json        | 65    | D     | true          |
| secret_leak         | 39    | F     | true          |
| stack_trace         | 69    | D     | true          |
| inconsistent_status | 89    | B     | true          |
| unreachable         | 40    | F     | true          |

Unchanged from Phase 4 lock.

## 27. Phase 5 AI Regression

- AI package tests: 100 passed.
- Isolation: audit-engine still has no AI imports.
- Public routes still do not accept or expose AI mutation.
- Server worker may call `AiEnrichmentService` only after completed deterministic audit when enabled.
- Score/grade/`report_json` immutability invariants remain.

## 28. Database Verification

Real migration closure list (all applied):

1. `0000_mushy_kree.sql`
2. `0001_ai_enrichment_lease.sql`
3. `0002_ai_enrichment_attempt_updated.sql`
4. `0003_audit_public_handle.sql`

- `audits.public_handle` NOT NULL + unique index (from `0003`).
- Existing rows backfilled with opaque handles.
- Report finalize can align `public_slug` to handle.
- No new queue-related SQL migration (Redis-only durability markers).
- No destructive volume deletes performed.

## 29. Security Review

| Control                                    | Status                                          |
| ------------------------------------------ | ----------------------------------------------- |
| Private targets rejected by guard          | Enforced (server)                               |
| No public fixture bypass                   | Enforced                                        |
| No private-target flag on public API       | Enforced                                        |
| Opaque unlisted handles                    | Enforced                                        |
| Private visibility → 404                   | Enforced                                        |
| Rate limits                                | Create fail-closed 503; status/report fail-open |
| No raw bodies/secrets in public DTO        | Enforced                                        |
| noindex on unlisted status/report          | Enforced                                        |
| Security headers                           | Enforced                                        |
| No x402 / wallet / blockchain product path | Enforced                                        |
| No public DeepSeek mutation route          | Enforced                                        |

## 30. Manual Validation Status

**Completed / Accepted** — product-owner manual functional review signed off **2026-07-14**.

Checklist: `docs/internal/PHASE_6_MANUAL_TEST.md`  
Visual checklist: `docs/internal/PHASE_6_VISUAL_REVIEW.md` (Visual Redesign V3 from **composite reference board**)

| Area                                        | Result                                      |
| ------------------------------------------- | ------------------------------------------- |
| Landing page                                | PASS                                        |
| Audit form                                  | PASS                                        |
| Processing page                             | PASS                                        |
| Completed report                            | PASS                                        |
| AI failed report state                      | PASS                                        |
| Rejected state                              | PASS                                        |
| Timeout state                               | PASS                                        |
| Report unavailable state                    | PASS                                        |
| Desktop responsive design                   | PASS                                        |
| Mobile 390px / 360px                        | PASS                                        |
| Keyboard and accessibility review           | PASS                                        |
| URL validation and private-target rejection | PASS                                        |
| Valid audit submission and report flow      | PASS                                        |
| Score, grade, category breakdown, findings  | PASS                                        |
| AI advisory separation                      | PASS                                        |
| Opaque share link                           | PASS                                        |
| Security/noindex headers                    | PASS                                        |
| Redis-down audit creation 503               | PASS                                        |
| Queue/worker recovery                       | PASS / covered by validated automated tests |
| **Overall product-owner decision**          | **ACCEPT**                                  |

Phase 6 is **ACCEPTED**. Recommended next phase: **Phase 7**.

## 31. Risk Register Changes

Updated to **v1.7**:

- **R-003** Phase 6 partial — create fail-closed when Redis limiter down; status/report fail-open; hashed abuse keys.
- **R-006** Phase 6 mitigated for public optional AI orchestration.
- **R-014** Phase 6 mitigated for public routes (opaque handle, noindex, redacted DTO); residual manual privacy review.
- **R-019b** Phase 6 presentation mapping mitigations; residual product-owner UI review.

## 32. Git Status

- Starting: clean `master` at `208ab8c`.
- Feature: `ce685f2` — `feat: implement phase 6 web product and public reports`
- Queue/abuse closure: `a693df1` — `fix: close phase 6 queue and abuse-control gaps`
- Latest residual: `6fa3721` — `fix: recover orphaned phase 6 audit jobs`
- No remote created; no `git push`.

## 33. Known Issues

1. Status/report rate-limit checks remain fail-open when Redis is unavailable (documented). Audit **create** is fail-closed (503).
2. Integration tests require migrated isolated DBs (`agentlint_test`, `agentlint_api_test`, `agentlint_ai_test`).
3. Playwright may show Next.js `allowedDevOrigins` HMR warnings for `127.0.0.1` (mitigated in `next.config.ts`; does not fail tests).
4. ~~Product-owner manual web review still pending~~ — **closed 2026-07-14** (manual + visual accepted; Phase 6 **ACCEPTED**).
5. ~~Orphan pending after full Redis loss~~ — closed in §39 (bounded DB recovery sweep + atomic claim).

## 34. Deviations from PRD

- None material. Paths follow PRD `POST/GET /api/v1/audits` and `GET /api/v1/reports/:slug` (slug = opaque public handle).
- Redis list queue used for bounded async execution (PRD-compatible; no large new queue framework).

## 35. Blockers and Uncertainties

- None. Product-owner manual functional and visual review accepted **2026-07-14**.
- No remaining Phase 6 product gate before Phase 7 planning.

## 36. Remaining Work

1. ~~Product-owner completes `docs/internal/PHASE_6_MANUAL_TEST.md`~~ — **done 2026-07-14**.
2. ~~Product-owner visual review (`PHASE_6_VISUAL_REVIEW.md`, composite board V3)~~ — **done 2026-07-14**.
3. Plan and implement **Phase 7** (x402 / payments) per PRD — **not started** in this sign-off patch.

## 37. Recommended Next Phase

**Phase 7** — payment readiness (x402) per PRD.

Phase 6 is **ACCEPTED**. Phase 7 is **not started** in this documentation sign-off patch.

---

## 38. Phase 6 Final Queue and Abuse-Control Closure

| Field                | Value                                                                            |
| -------------------- | -------------------------------------------------------------------------------- |
| **Status**           | Automated validation green; product-owner review later **ACCEPTED** (2026-07-14) |
| **Date**             | 2026-07-13 (closure); sign-off 2026-07-14                                        |
| **Commit message**   | `fix: close phase 6 queue and abuse-control gaps`                                |
| **Final commit SHA** | `a693df10fd173844a78557c464e1012e7554fec2`                                       |
| **Scope**            | Security + durable queue only — **no** Phase 7 / x402 / wallet / chain           |

### 38.1 Public URL query rejection

Fail-closed MVP policy (server authority):

- Reject username/password
- Reject non-empty query string (including non-secret params)
- Reject fragments
- Path allowed

Safe error code: `PUBLIC_URL_QUERY_NOT_ALLOWED` (credentials: `PUBLIC_URL_CREDENTIALS_NOT_ALLOWED`).  
Raw URL/query never included in errors, logs, DB targets, Redis jobs, or public DTOs.  
Client validation updated for UX; landing/form copy explains path-only public URLs.

### 38.2 Safe queue payload

Production job schema `audit-job-v2`:

```json
{
  "schemaVersion": "audit-job-v2",
  "auditId": "<uuid>",
  "attempt": 0,
  "enqueuedAt": "<iso>",
  "requestId": "..."
}
```

Worker loads audit + `audit_targets.normalized_url` (no query), validates state, calls production `AuditOrchestrator.executePrepared()` only. No fixture/custom executor/private flags.

Architecture tests reject URL/body/query fields on the payload schema. Serialized Redis jobs assert absence of `http(s)://`, query strings, credentials, and service description text.

### 38.3 Claim / ACK / lease / recovery model

Pattern **B**: atomic pending → processing list with visibility lease.

| Capability                   | Implementation                                                 |
| ---------------------------- | -------------------------------------------------------------- |
| Atomic claim                 | `BLMOVE` / `BRPOPLPUSH` pending → processing                   |
| Ownership / claim token      | Random token + Redis lease key                                 |
| Visibility lease             | Fixed `AUDIT_QUEUE_LEASE_MS` (default 120s); not unbounded     |
| ACK                          | Only after terminal audit state observed                       |
| Expired reclaim              | Recovery loop requeues or dead-letters                         |
| Bounded retries              | `AUDIT_QUEUE_MAX_ATTEMPTS` (default 3)                         |
| Dead-letter                  | `agentlint:audit:jobs:dead` + terminal `QUEUE_RETRY_EXHAUSTED` |
| Duplicate claim safety       | DB `tryMarkRunning` + status idempotency                       |
| Graceful shutdown            | Worker stop requeues claimed job                               |
| No DB txn across target HTTP | Unchanged orchestrator contract                                |
| Stale `running` recovery     | `STALE_RUNNING_RECOVERED` terminal when past lease window      |

### 38.4 Enqueue failure policy

- Prepare succeeds but enqueue fails → outbox write attempt; HTTP **503** `QUEUE_UNAVAILABLE` + `Retry-After`
- Outbox + enqueue both fail → mark audit rejected/failed (no permanent silent pending)
- Same Idempotency-Key reuses the same audit row (no second create)
- Outbox drain recovery enqueues unprocessed prepared work with dedup
- Completed audits are never deleted

### 38.5 Rate-limit fail-closed creation

| Path            | Redis limiter down                                                        |
| --------------- | ------------------------------------------------------------------------- |
| `POST /audits`  | Fail-closed → **503** `RATE_LIMIT_UNAVAILABLE`; no prepare/enqueue/target |
| Status / report | Fail-open (documented); keep no-store/noindex                             |

No Redis error strings exposed. Arbitrary `X-Forwarded-For` ignored when `TRUST_PROXY=false`.

### 38.6 Header / access tests

Verified/added:

- Unknown handle → 404
- Private report → 404
- Wrong opaque handle → 404
- Internal audit UUID as handle → 404
- Unlisted status/report: `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store` / private, `Referrer-Policy`, `X-Content-Type-Options`
- Public DTO: no internal IDs, no raw query
- Share links use opaque public handle only

### 38.7 Exact command results (closure run)

| Command                   | Exit Code | Result                          |
| ------------------------- | --------- | ------------------------------- |
| `docker compose up -d`    | 0         | postgres + redis healthy        |
| `docker compose ps`       | 0         | both Up (healthy)               |
| `pnpm db:migrate`         | 0         | complete (4 SQL files present)  |
| `pnpm lint`               | 0         | Pass                            |
| `pnpm typecheck`          | 0         | Pass                            |
| `pnpm test`               | 0         | Pass                            |
| `pnpm test:unit`          | 0         | Pass                            |
| `pnpm test:integration`   | 0         | Pass                            |
| `pnpm test:security`      | 0         | Pass (87)                       |
| `pnpm test:architecture`  | 0         | Pass (engine 9 + AI 7 + api 10) |
| `pnpm test:engine`        | 0         | Pass (30 + 7 skipped)           |
| `pnpm test:ai`            | 0         | Pass (100)                      |
| `pnpm test:web`           | 0         | Pass (13)                       |
| `pnpm test:api`           | 0         | Pass (64)                       |
| `pnpm test:e2e`           | 0         | Pass (5)                        |
| `pnpm test:accessibility` | 0         | Pass (2)                        |
| `pnpm test:public-copy`   | 0         | Pass (18 files)                 |
| `pnpm format:check`       | 0         | Pass                            |
| `pnpm build`              | 0         | Pass                            |
| `pnpm audit:fixture`      | 0         | Phase 4 scores locked           |
| `pnpm ai:fixture`         | 0         | Phase 5 AI fixtures green (16)  |
| `GET /health`             | 200       | ok (app.integration)            |
| `GET /ready`              | 200       | ready (app.integration)         |
| Web home e2e              | 0         | Landing + form keyboard pass    |

### 38.8 Test counts (API package after closure)

| Suite             | Count |
| ----------------- | ----- |
| API total         | 64    |
| API architecture  | 10    |
| Queue unit        | 8     |
| Queue integration | 3     |
| Public audits     | 22    |
| Web unit          | 13    |
| AI                | 100   |

### 38.9 Phase 4 / 5 regression

Phase 4 fixture scores remain locked: **99/A, 65/D, 39/F, 69/D, 89/B, 40/F**.  
Phase 5 AI fixtures remain green; AI does not mutate score/grade/`report_json`.

### 38.10 Manual product-owner review

**Accepted 2026-07-14.** Checklist in `docs/internal/PHASE_6_MANUAL_TEST.md` (query rejection, idempotency, headers, worker restart recovery, Redis-down create, share URL without UUID, mobile/keyboard) — all PASS / ACCEPT.

Recommended next phase: **Phase 7**.

---

## 39. Phase 6 Redis-Loss Recovery Closure

| Field                | Value                                                                            |
| -------------------- | -------------------------------------------------------------------------------- |
| **Status**           | Automated validation green; product-owner review later **ACCEPTED** (2026-07-14) |
| **Date**             | 2026-07-13 (closure); sign-off 2026-07-14                                        |
| **Commit message**   | `fix: recover orphaned phase 6 audit jobs`                                       |
| **Final commit SHA** | `6fa372115264e14f1bf55ebc3e27397aa2ec4476`                                       |
| **Scope**            | Durability residual + docs consistency only — **no** Phase 7                     |

### 39.1 Residual closed

After **full Redis data loss** (pending/processing/outbox/lease/dedup wiped), a DB `pending` audit with no queue markers could remain permanently unworked.

**Fix:** bounded recovery sweep in `AuditJobQueue.recoverOrphanPendingAudits()`:

| Guard             | Behavior                                                           |
| ----------------- | ------------------------------------------------------------------ |
| Status filter     | Only `pending` (`listPendingCreatedBefore`)                        |
| Grace period      | Only audits older than `AUDIT_QUEUE_ORPHAN_GRACE_MS` (default 60s) |
| Marker skip       | Skip if pending/processing/outbox/lease/dedup marker exists        |
| Atomic claim      | Redis `SET NX` on `agentlint:audit:job:recovery:{auditId}`         |
| Dual workers      | Exactly one claim → one enqueue                                    |
| Terminal safety   | Never requeue completed/rejected/failed/timed_out                  |
| Batch / frequency | Max batch 100 (default 20); runs on recovery loop interval         |
| Payload           | `audit-job-v2` identifiers only — never URL/query                  |
| Enqueue failure   | Release claim; audit row retained; retryable on next sweep         |
| Target HTTP       | Sweep only enqueues; does not hold DB txn across sampling          |
| Same redelivery   | Worker + `tryMarkRunning` remain idempotent                        |

### 39.2 Documentation consistency

- §8 no longer claims queue jobs carry request URL; documents `audit-job-v2` only.
- §16 documents create fail-closed vs status/report fail-open.
- Migration list includes all four real SQL migrations.
- `docs/WEB_PRODUCT.md` / `docs/PUBLIC_REPORTS.md` aligned with queue + rate-limit policy and orphan recovery.

### 39.3 Tests added

- Full Redis loss + aged pending → recovery enqueues once (safe payload)
- Two recovery workers → one claim/enqueue
- Recent pending skipped before grace period
- Completed never requeued
- Enqueue failure retryable; audit not deleted
- No raw URL/query in recovery logs or queue jobs

### 39.4 Exact command results (residual run)

| Command                  | Exit Code | Result                                    |
| ------------------------ | --------- | ----------------------------------------- |
| `pnpm lint`              | 0         | Pass                                      |
| `pnpm typecheck`         | 0         | Pass                                      |
| `pnpm test:api`          | 0         | Pass (70 tests — was 64 before residual)  |
| `pnpm test:integration`  | 0         | Pass (API 34 incl. 6 new orphan recovery) |
| `pnpm test:architecture` | 0         | Pass (engine 9 + AI 7 + api 10)           |
| `pnpm test:security`     | 0         | Pass (87)                                 |
| `pnpm test:public-copy`  | 0         | Pass (18 files)                           |
| `pnpm format:check`      | 0         | Pass                                      |
| `pnpm build`             | 0         | Pass                                      |

Product-owner review later **ACCEPTED** (**2026-07-14**). Recommended next phase: **Phase 7**.

---

## 40. Phase 6 Visual Product Refinement

| Field              | Value                                                                                                                                  |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**         | Automated validation **green**; product-owner visual review later **ACCEPTED** (2026-07-14; final baseline is V3 composite board §41)  |
| **Date**           | 2026-07-13 (refinement); sign-off 2026-07-14                                                                                           |
| **Commit message** | `feat: refine phase 6 web product design`                                                                                              |
| **Scope**          | Frontend visual redesign only — **no** Phase 7, x402, payment, wallet, blockchain, backend behavior, migrations, or public fixture API |

### 40.1 Reference files reviewed

| File                                                     | Notes                                                                                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `design-references/d2900dedd2bef316ee325370a84a82d6.jpg` | Lunaris-style multi-screen SaaS collage: soft lavender hero, card grids, generous whitespace, dual CTAs, floating product frames |
| `docs/internal/DESIGN_DIRECTION.md`                      | Phase 0 analysis of what to adopt vs reject                                                                                      |

**Inspiration taken:** layout rhythm, spacing, soft elevation, card treatment, dual CTAs, section composition, clean nav.  
**Not copied:** brand names, fake social logos, template copy, heavy purple marketing frames, WordPress theme chrome.

### 40.2 Design decisions

- Clean light / off-white canvas with charcoal text and lavender focus accents
- Lime reserved for sparse accent CTAs (not every button)
- Sticky glass header; simple product nav + “Audit an API”
- Score card as charcoal focal surface with text grade (not color-only)
- AI advisory: dashed lavender panel + “Does not affect score”
- Info findings: “Optional improvement”
- Processing steps approximate only — **no fake progress percentage**
- Presentation-only `/visual-review/[state]` for screenshots (noindex; no engine bypass)

### 40.3 Components created / refined

| Area      | Items                                                                                                                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tokens    | `packages/ui/src/tokens.css`, `tokens.ts`                                                                                                                                                                     |
| Utilities | `apps/web/app/globals.css` (container, card, btn, input, badge, motion, header glass, hero glow)                                                                                                              |
| Shell     | `PageShell`, `SiteHeader`, `SiteFooter`                                                                                                                                                                       |
| UI kit    | `Container`, `SectionHeading`, `PrimaryButton`/`SecondaryButton`/`ButtonLink`, `Badge`, `FeatureCard`, `ScoreCard`/`PreviewScoreCard`, `StatusBadge`, `TrustBanner`, `EmptyState`/`ErrorState`/`LoadingState` |
| Flows     | `AuditForm`, `StatusPoller`, `ReportView`                                                                                                                                                                     |

### 40.4 Routes redesigned

| Route                         | Change                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| `/`                           | Full landing: hero, trust, how it works, checks, report preview, safety, limitations, CTA |
| `/audit`                      | Hierarchy + helper cards for URL policy                                                   |
| `/audits/[publicHandle]`      | Step indicator + honest terminal states                                                   |
| `/reports/[publicHandle]`     | Score-first report + separated AI + share                                                 |
| `error.tsx` / `not-found.tsx` | Calm recovery UI                                                                          |
| `/visual-review/[state]`      | Mock presentation for visual artifacts only                                               |

### 40.5 Responsive validation

Playwright checks for **360 / 390 / 768** overflow on landing; design targets also **1024 / 1440**. Product-owner visual QA completed **2026-07-14** (final baseline: V3 composite reference board, §41).

### 40.6 Accessibility validation

- Main landmark + skip link
- Labeled form controls; errors via `role=alert` + `aria-invalid`
- Keyboard path to primary CTAs; Escape closes mobile menu
- Score/grade include text
- `prefers-reduced-motion` disables entrance/pulse animations

### 40.7 Screenshots generated

Directory: **`artifacts/phase6-visual-review/`**

| File                       | State                   |
| -------------------------- | ----------------------- |
| `landing-desktop-1440.png` | Landing @ 1440          |
| `landing-mobile-390.png`   | Landing @ 390           |
| `audit-form-desktop.png`   | Audit form              |
| `processing-page.png`      | Processing mock         |
| `completed-report.png`     | Completed report mock   |
| `ai-failed-report.png`     | AI failed, score intact |
| `rejected-state.png`       | Rejected terminal       |
| `timeout-state.png`        | Timeout terminal        |
| `report-unavailable.png`   | Live 404 report path    |

Binary screenshots may be **not committed** if repository policy disallows binary artifacts; location is documented here and in `docs/internal/PHASE_6_VISUAL_REVIEW.md`.

### 40.8 Documentation

| Doc                                      | Purpose                                                  |
| ---------------------------------------- | -------------------------------------------------------- |
| `docs/DESIGN_SYSTEM.md`                  | Tokens, components, a11y, motion, copy rules             |
| `docs/internal/PHASE_6_VISUAL_REVIEW.md` | Owner checklist — **Accepted 2026-07-14** (V3 composite) |
| This section                             | Closure record                                           |

### 40.9 Command results

| Command                   | Exit | Result                                                        |
| ------------------------- | ---- | ------------------------------------------------------------- |
| `pnpm lint`               | 0    | Pass                                                          |
| `pnpm typecheck`          | 0    | Pass                                                          |
| `pnpm test:web`           | 0    | Pass (18 tests)                                               |
| `pnpm test:e2e`           | 0    | Pass (26 tests, includes visual screenshots)                  |
| `pnpm test:accessibility` | 0    | Pass (5 tests)                                                |
| `pnpm test:public-copy`   | 0    | Pass (29 files)                                               |
| `pnpm test:api`           | 0    | Pass (70 tests; stop live `dev:api` first if it drains Redis) |
| `pnpm test:architecture`  | 0    | Pass (engine 9 + AI 7 + api 10)                               |
| `pnpm format:check`       | 0    | Pass                                                          |
| `pnpm build`              | 0    | Pass (includes `/visual-review/[state]`)                      |

### 40.10 Known visual issues

- Live completed-report screenshots use **mock presentation data** (`/visual-review/*`) because e2e does not start a real public audit against the internet.
- Report preview on landing is **illustrative layout only** (seeded UI numbers), not a public fixture bypass of the engine.
- Product-owner may still want micro-adjustments to hero type scale or card density after human review.

### 40.11 Manual visual review

Superseded by V3 composite-board baseline (§41). Product-owner visual review **Accepted 2026-07-14**. See `docs/internal/PHASE_6_VISUAL_REVIEW.md`.

---

## 41. Phase 6 Visual Redesign V3 — Composite Reference Board

| Field              | Value                                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Status**         | Automated validation **green** — product-owner visual review **ACCEPTED** (2026-07-14)                                             |
| **Date**           | 2026-07-14 (V3 rebuild + product-owner visual sign-off)                                                                            |
| **Commit message** | `feat: rebuild phase 6 UI from visual reference board`                                                                             |
| **Scope**          | Frontend visual redesign only — **no** Phase 7, backend/API, DB, engine, scoring, queue, Redis, AI contracts, handles, rate limits |

### 41.1 Reference file analyzed

- **Primary:** `design-references/agentlint-ui-reference-board.png`
- Single composite image with **9 panels** (panel labels are identifiers only, not UI copy)

### 41.2 Nine panels mapped

| #   | Panel label          | Target                                     |
| --- | -------------------- | ------------------------------------------ |
| 1   | landing-desktop-1440 | `/` desktop hero + full landing sections   |
| 2   | audit-form-desktop   | `/audit` two-column form + sidebar         |
| 3   | completed-report     | Report completed with ScoreRing + bars     |
| 4   | landing-mobile-390   | `/` mobile (hamburger, stacked hero)       |
| 5   | processing-page      | ProgressStepper processing layout          |
| 6   | ai-failed-report     | AI unavailable; deterministic score intact |
| 7   | rejected-state       | Target rejected EmptyState                 |
| 8   | timeout-state        | Audit timed out EmptyState                 |
| 9   | report-unavailable   | Report unavailable ErrorState              |

### 41.3 Pages redesigned

- Landing: sharp headline “Audit public APIs before agents depend on them.”; ReportPreview; compact trust row; all sections retained; no orbs/marquee/blur
- Audit: form left, helpers right; mobile stacks helpers under form
- Processing: ProgressStepper (lime current step); approximate steps only
- Report: ScoreRing, CategoryBar, findings list, AI panel with purple accent label
- Terminal states: RejectedState, TimeoutState, report unavailable

### 41.4 Components

SiteHeader, SiteFooter, PageShell, buttons, StatusBadge, ScoreRing, CategoryBar, ReportPreview, AuditForm, ProgressStepper, ReportView (findings + AI + share), EmptyState / ErrorState / RejectedState / TimeoutState.

Tokens: warm off-white `#F7F8F5`, lime `#B7E532`, AI purple `#6D5BD0` only on advisory.

### 41.5 Responsive results

Validated targets: 360 × 800, 390 × 844, 768 × 1024, 1024 × 768, 1440 × 900.

Rules enforced in layout: no horizontal overflow checks in e2e; desktop nav without hamburger; mobile hamburger without desktop primary nav; no giant blank viewport between hero and next section.

### 41.6 Accessibility results

Semantic landmarks, focus-visible (lime-dark), form labels, aria-live status, Escape mobile menu, score/grade as text, no `dangerouslySetInnerHTML`, reduced-motion baseline.

### 41.7 Screenshots

Directory: **`artifacts/phase6-visual-review-v3/`**

| File                       | State                   |
| -------------------------- | ----------------------- |
| `landing-desktop-1440.png` | Landing @ 1440          |
| `landing-mobile-390.png`   | Landing @ 390           |
| `audit-form-desktop.png`   | Audit form              |
| `processing-page.png`      | Processing mock         |
| `completed-report.png`     | Completed report mock   |
| `ai-failed-report.png`     | AI failed, score intact |
| `rejected-state.png`       | Rejected terminal       |
| `timeout-state.png`        | Timeout terminal        |
| `report-unavailable.png`   | Live 404 report path    |

### 41.8 Documentation

| Doc                                      | Purpose                            |
| ---------------------------------------- | ---------------------------------- |
| `docs/DESIGN_SYSTEM.md`                  | V3 tokens, components, a11y, copy  |
| `docs/internal/PHASE_6_VISUAL_REVIEW.md` | Owner checklist + V3 panel mapping |
| This section                             | Closure record                     |

### 41.9 Command results

| Command                   | Exit | Result                                    |
| ------------------------- | ---- | ----------------------------------------- |
| `pnpm lint`               | 0    | Pass                                      |
| `pnpm typecheck`          | 0    | Pass                                      |
| `pnpm test:web`           | 0    | Pass (18 tests)                           |
| `pnpm test:e2e`           | 0    | Pass (26 tests, includes V3 screenshots)  |
| `pnpm test:accessibility` | 0    | Pass (5 tests; also covered in e2e suite) |
| `pnpm test:public-copy`   | 0    | Pass (43 files)                           |
| `pnpm test:api`           | 0    | Pass (70 tests)                           |
| `pnpm test:architecture`  | 0    | Pass (engine 9 + AI 7 + api 10)           |
| `pnpm format:check`       | 0    | Pass                                      |
| `pnpm build`              | 0    | Pass (includes `/visual-review/[state]`)  |

### 41.10 Known visual differences

- Reference board is illustrative; product copy and real findings structure may differ slightly
- Processing steps are approximate (no backend sub-step status enum)
- Live completed-report screenshots use `/visual-review/*` mocks
- Landing ReportPreview numbers are illustrative layout only

### 41.11 Product-owner review

**Accepted 2026-07-14.** Visual redesign V3 used the **composite reference board** (`design-references/agentlint-ui-reference-board.png`, 9 panels). See `docs/internal/PHASE_6_VISUAL_REVIEW.md`.

All owner visual items PASS (landing, audit form, processing, completed report, AI failed, rejected, timeout, report unavailable, desktop + mobile 390/360, keyboard/a11y).

Phase 6 overall decision: **ACCEPTED**. Recommended next phase: **Phase 7** (not started in this sign-off documentation patch).

---

## 42. Phase 6 Final Product-Owner Sign-Off

| Field                   | Value                                                                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**              | **ACCEPTED**                                                                                                                                 |
| **Sign-off date**       | **2026-07-14**                                                                                                                               |
| **Scope of this patch** | Documentation only — no source, backend, API, DB, design system, engine, scoring, queue, Redis, AI contracts, or production behavior changes |
| **Manual review**       | Completed / Accepted — `docs/internal/PHASE_6_MANUAL_TEST.md`                                                                                |
| **Visual review**       | Completed / Accepted — `docs/internal/PHASE_6_VISUAL_REVIEW.md` (V3 **composite reference board**)                                           |
| **Overall decision**    | **ACCEPT**                                                                                                                                   |
| **Recommended next**    | **Phase 7** (payment readiness / x402) — **not started** here                                                                                |

### 42.1 Commands run on this sign-off patch

Only the following were run for this documentation update (no full suite re-run claimed):

| Command                 | Purpose                                      |
| ----------------------- | -------------------------------------------- |
| `pnpm format:check`     | Formatting gate for docs-only change         |
| `pnpm test:public-copy` | Public copy policy scan                      |
| `git status`            | Confirm docs-only working tree before commit |

Historical automated command tables in §23, §38.7, §39.4, §40.9, and §41.9 remain records of earlier implementation closures and are **not** re-asserted as having been re-run on this patch.
