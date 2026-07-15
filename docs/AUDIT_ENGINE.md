# Deterministic Audit Engine (Phase 4)

- **Package:** `@agentlint/audit-engine`
- **Engine version:** `audit-engine-v1`
- **Score version:** `score-v1.1`
- **PRD:** v1.1 §11–14

## 1. Architecture

```
engine/     orchestrator, contracts, URL privacy, error mapping
checks/     frozen versioned registry
scoring/    pure score-v1.1
findings/   catalog + stable keys + redacted evidence
sampling/   max 3 GET via createSafeHttpClient
report/     snapshot builder + limitations
fixtures/   offline samples (CLI only; not package-root export)
testing/    test orchestrator factory (excluded from production build)
```

## 2. Audit lifecycle

1. Parse request (production schema — **no** `fixtureName`).
2. Split `requestUrl` (memory) vs `displayUrl` (no query — persisted).
3. Create/get target; create audit idempotently.
4. If existing **pending/running** → return `inProgress` (no re-sample).
5. If existing terminal → return stored result.
6. Live: TargetSafetyGuard pre-flight → may reject / timed_out.
7. `pending → running`.
8. Sample (max 3) **outside** DB transactions.
9. Run checks; pure score.
10. Build + validate report snapshot in memory.
11. **One** DB transaction: runs + findings + completed + report finalize.
12. Return `DeterministicAuditResult`.

## 3. Safe HTTP boundary

- Live path: `createLiveSampleExecutor(createSafeHttpClient())` only.
- Architecture tests forbid `fetch` / axios / undici / `node:http|https|net|tls` / `dns.*` in engine modules (Phase 3 safe-http/target-guard excluded).
- No `ALLOW_PRIVATE_TARGETS`.

## 4. Production vs fixture boundary

| Surface | Production                           | Fixture CLI/tests                                 |
| ------- | ------------------------------------ | ------------------------------------------------- |
| Request | `DeterministicAuditRequest` (strict) | Clean request + internal hooks                    |
| Entry   | `runDeterministicAudit`              | `runDeterministicFixtureAudit` (not package root) |
| Network | Always SafeHttpClient                | In-memory samples                                 |
| Guard   | Always                               | Skipped offline                                   |
| Export  | Package root                         | CLI / `src/fixtures` / `src/testing` only         |

## 5. Sampling policy

- Max **3** GET samples (PRD §11.4).
- primary + reliability repeat + discovery (allowlist) or third repeat.
- No credentials/cookies/authorization headers.
- Bodies inspected in memory only — never persisted.

## 6–8. Check registry / catalog / evidence

See `listDeterministicCheckIds()` (frozen snapshot in architecture tests).  
Finding keys: `<check-id>:<normalized-evidence-key>`.  
Evidence passes Phase 2 redaction guard; secrets store **type**, not value.

### Implemented checks (17)

| Check ID                                | Category              |
| --------------------------------------- | --------------------- |
| `http.reachable.v1`                     | reliability           |
| `transport.https.enabled.v1`            | security_hygiene      |
| `transport.redirect.https_downgrade.v1` | security_hygiene      |
| `http.content_type.present.v1`          | api_correctness       |
| `http.content_type.match.v1`            | api_correctness       |
| `response.json.valid.v1`                | api_correctness       |
| `http.status.success.v1`                | reliability           |
| `http.status.consistent.v1`             | reliability           |
| `response.shape.consistent.v1`          | api_correctness       |
| `reliability.latency.v1`                | reliability           |
| `response.error.machine_readable.v1`    | agent_usability       |
| `security.secret_pattern.v1`            | security_hygiene      |
| `security.stack_trace.v1`               | security_hygiene      |
| `security.internal_path.v1`             | security_hygiene      |
| `security.headers.v1`                   | security_hygiene      |
| `observability.request_id.v1`           | agent_usability       |
| `docs.openapi.hint.v1`                  | marketplace_readiness |

## 10–13. Scoring

**Formula:** category scores start at 100; unique finding-key penalties subtract; weighted average (PRD weights); apply caps; clamp 0–100; grade.

| Category              |      Weight |
| --------------------- | ----------: |
| Reliability           |          25 |
| API Correctness       |          20 |
| Security Hygiene      |          25 |
| Agent Usability       |          15 |
| Marketplace Readiness |          15 |
| Payment Readiness     | 0 (Phase 7) |

|  Score | Grade |
| -----: | ----- |
| 90–100 | A     |
|  80–89 | B     |
|  70–79 | C     |
|  50–69 | D     |
|   0–49 | F     |

**Caps (score-v1.1):**

| Cap                        |                Max score | Trigger                                                                  |
| -------------------------- | -----------------------: | ------------------------------------------------------------------------ |
| critical                   |                       49 | Any critical finding                                                     |
| ≥2 high                    |                       69 | Two or more high findings                                                |
| unreachable                |                       40 | No successful sample                                                     |
| invalid JSON               |                       65 | `response.json.valid.v1`                                                 |
| secret                     |                       39 | `security.secret_pattern.*`                                              |
| status inconsistent        | **89** (max grade **B**) | `http.status.consistent.v1`                                              |
| status inconsistent severe | **79** (max grade **C**) | Same check with severity `high` (repeated 5xx or success ratio &lt; 50%) |

Finding key for status consistency remains stable: `http.status.consistent.v1:status_set`.

**Confidence:** metadata only (no penalty scaling).

### Endpoint outcome vs response hygiene (score-v1.1 unchanged)

The numeric score and letter grade describe **response / implementation hygiene** —
quality of the observed HTTP behavior (TLS, secrets, headers, consistency, etc.).
They are **not** a claim that the exact requested endpoint is available.

**Endpoint readiness** is a separate deterministic product conclusion:

| Concept               | Field(s)                                               | Owner                                              |
| --------------------- | ------------------------------------------------------ | -------------------------------------------------- |
| Endpoint outcome      | `endpointOutcome`                                      | Pure mapper from engine evidence                   |
| Readiness verdict     | `readinessVerdict`                                     | Same mapper (`ready`, `not_ready`, `protected`, …) |
| Score meaning         | `scoreLabel` = `readiness_score` \| `response_hygiene` | Derived from verdict                               |
| Numeric score / grade | `overallScore`, `grade`                                | score-v1.1 (unchanged)                             |

Mapper: `packages/shared/src/domain/endpoint-outcome.ts` (`deriveEndpointOutcome`).  
Engine storage: `buildEndpointOutcomeFromSamples` → additive fields on `report-v1` snapshot.  
AI **must not** set or mutate outcome/verdict/score fields.

Examples under score-v1.1:

- Clean **404**: reliability penalty 15 → ~96 / Grade A **hygiene**; verdict **`not_ready`**, outcome **`not_found`**.
- Clean **500**: same hygiene score pattern; verdict **`not_ready`**, outcome **`server_error`**.
- Clean **200**: high score may remain **readiness score**; verdict **`ready`** (or `ready_with_attention`).

`http.status.success.v1` defaultPenalty remains **15** (catalog). Visitor title/summary/remediation are status-specific (not the generic “Non-success HTTP status” string).

### Product-owner scoring calibration (score-v1.1)

Product-owner fixture review rejected `inconsistent_status` at **97/A** as unrealistic for mixed 2xx/5xx responses. Calibration:

- Any detected status inconsistency cannot receive grade **A** (cap 89).
- Mixed success/error samples target maximum grade **B**.
- Repeated 5xx or success ratio &lt; 50% elevates severity to `high` and applies cap 79 (max grade **C**).
- Other fixtures (healthy, invalid JSON, secret, stack_trace, unreachable) keep their existing caps/scores.
- Engine version stays `audit-engine-v1`; only the score model version bumps to `score-v1.1`.

## 15–16. Persistence transaction

Atomic completion:

1. Insert runs
2. Insert findings
3. Mark completed
4. Finalize immutable report (+ usage event)

All in **one** transaction via `ReportPersistenceService.finalizeReport(..., { tx })`.  
Failure rolls back — no completed audit without report.

## 18. Idempotency and concurrency

- Same key + fingerprint → existing audit.
- If existing **pending/running** → `inProgress: true`, **no** outbound/sampling.
- Same key + different fingerprint → `IDEMPOTENCY_CONFLICT`.

## 20. Error mapping

| Class                       | Status                                                |
| --------------------------- | ----------------------------------------------------- |
| Private/blocked/policy SSRF | `rejected`                                            |
| DNS / total / body timeout  | `timed_out` (`pending→running→timed_out` when needed) |
| TLS / oversized / internal  | `failed`                                              |

## 21. Privacy rules

- Persist/report URL: **no query string** (`toPersistedDisplayUrl`).
- Fingerprint may hash canonical full request URL (including query) without storing it.
- Never log full bodies or raw secrets.

## 22. Performance limits

Inherited from Phase 3: total deadline 15s, 1 MiB body, max 3 redirects, max 3 samples.

## 23. Test matrix

| Suite            | Command                                |
| ---------------- | -------------------------------------- |
| Unit engine      | `pnpm test:engine`                     |
| Architecture     | `pnpm test:architecture`               |
| Security Phase 3 | `pnpm test:security`                   |
| Fixtures         | `pnpm audit:fixture`                   |
| Integration      | `pnpm test:integration` (DATABASE_URL) |

## 24. Non-goals

- DeepSeek / AI findings
- Public audit HTTP routes
- x402
- Active/ownership-verified mode
- YAML OpenAPI

## Scripts

```bash
pnpm test:engine
pnpm test:architecture
pnpm audit:fixture
```

## Production entry

```ts
import { runDeterministicAudit } from "@agentlint/audit-engine";

await runDeterministicAudit(
  { targetUrl: "https://api.example.com/health", source: "internal", mode: "passive_public" },
  { db, hashSecret },
);
```
