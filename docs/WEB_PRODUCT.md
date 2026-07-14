# Web Product

- **Phase:** 6
- **Apps:** `apps/web` (Next.js 16), `apps/api` (Express)
- **PRD:** v1.1 §23, Phase 6

## 1. Architecture

```text
Browser (apps/web)
  → POST /api/v1/audits          (apps/api)
  → GET  /api/v1/audits/:handle
  → GET  /api/v1/reports/:handle

apps/api
  → PublicAuditApplicationService
  → AuditOrchestrator.prepare()     (pending row + publicHandle)
  → Redis audit job queue
  → AuditOrchestrator.executePrepared()
  → optional AiEnrichmentService (non-blocking)
```

Web never imports `@agentlint/database` or `@agentlint/audit-engine`.
API never accepts fixtures, report snapshots, or AI output from callers.

## 2. Routes (web)

| Path                      | Purpose                |
| ------------------------- | ---------------------- |
| `/`                       | Landing page           |
| `/audit`                  | Full audit form        |
| `/audits/[publicHandle]`  | Status polling         |
| `/reports/[publicHandle]` | Public/unlisted report |
| `/api/health`             | Web process health     |

## 3. Audit submission

Form fields:

- Required public URL (path only)
- Optional service name / description
- Consent that the target is public and authorized

**Public URL policy (Phase 6 MVP, fail-closed):**

- Reject embedded username/password
- Reject non-empty query string (including non-secret params)
- Reject fragments
- Path is allowed

Client validation is UX-only (scheme, credentials, query, fragment, length).
Server Zod/application validation is the security authority (`PUBLIC_URL_QUERY_NOT_ALLOWED` and related safe codes). Errors never echo raw URL or query values.

## 4. Execution model

1. `POST /api/v1/audits` validates body and creates a **pending** audit via `prepare()`.
2. Returns **202** only after the job is durably accepted by Redis (or **200** for completed idempotent replay).
3. Redis durable queue payload is production schema **`audit-job-v2`**: safe identifiers only
   (`schemaVersion`, `auditId`, `attempt`, `enqueuedAt`, optional `requestId`) —
   never request URL, query, body, credentials, or free-text fields.
4. Worker claims with lease (pending→processing), loads audit + target from DB, uses persisted normalized URL (no query), runs `executePrepared()`.
5. ACK only after terminal audit state is stored. Expired leases reclaim; bounded retries; dead-letter after max attempts.
6. On completion, immutable `report_json` is finalized; optional AI enrichment may start afterward.
7. After full Redis data loss, a bounded age-gated DB recovery sweep re-enqueues orphan `pending` audits
   (grace period, atomic recovery claim, max batch) with the same identifiers-only payload.
   Completed/rejected/failed/timed_out audits are never requeued. Enqueue failures stay retryable
   and never delete the audit row. Recovery does not hold a DB transaction across target HTTP.

Enqueue failure on create: safe **503** (`QUEUE_UNAVAILABLE`); outbox recovery or mark failed — no permanent silent pending. Same Idempotency-Key does not create another audit.

Tradeoff: async queue adds a short delay vs fully synchronous MVP, but keeps HTTP bounded and crash-aware with limited retries.

## 5. Polling

- Initial delay ~1.5s, backoff up to 8s, max ~80 attempts
- Stops on terminal status or unmount
- Does not create audits or re-trigger AI

## 6. Rate limiting

Redis counters with **hashed** subjects (no long-term raw IP keys):

| Scope                      | Default      |
| -------------------------- | ------------ |
| Audit create / IP          | 10 / hour    |
| Audit create / target host | 5 / hour     |
| Status poll                | 60 / minute  |
| Report read                | 120 / minute |

**Split failure policy:**

| Path            | Redis limiter unavailable                                      |
| --------------- | -------------------------------------------------------------- |
| Audit create    | **Fail-closed** → HTTP 503 + `Retry-After`; no prepare/enqueue |
| Status / report | **Fail-open** (documented) — continue serving reads            |

Never expose raw Redis errors. `TRUST_PROXY` must be explicit; arbitrary `X-Forwarded-For` is ignored when false.

## 7. Security headers

Web (Next.js headers): CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, frame deny, HSTS in production, `noindex` on `/reports/*` and `/audits/*`.

API: Helmet + nosniff + frame deny + noindex on report/status responses.

## 8. Privacy and logging

- Structured logs with request ID
- Public handle **prefix only**
- No raw query strings, request bodies, report JSON, AI payloads, or full share tokens

## 9. Accessibility

- Semantic landmarks and headings
- Labeled form controls
- Focus-visible styles
- ARIA live status on processing
- Score and grade as text (not color alone)

## 10. Responsive behavior

Layout targets mobile (~360px), tablet, and desktop. Long URLs break safely; score cards use flexible grids.

## 11. Error states

Rejected / timed out / failed messages are honest and non-technical. Global `error.tsx` and `not-found.tsx` avoid leaking stacks.

## 12. Tests

- `pnpm test:web` — unit (validation, polling)
- `pnpm test:api` — API unit + integration
- `pnpm test:e2e` / `pnpm test:accessibility` — Playwright
- `pnpm test:public-copy` — forbidden competition language

## 13. Non-goals (Phase 6)

- Login, teams, admin dashboard
- Public searchable report directory
- Ownership verification
- Fixture mode on public API

## 14. Phase 7 payment surface (additive)

| Path                  | Role                                                        |
| --------------------- | ----------------------------------------------------------- |
| `POST /api/v1/audits` | Free / preview create (unchanged)                           |
| `POST /asp/v1/audit`  | **Paid** A2MCP path (x402 V2, X Layer testnet when enabled) |

### `/audit` information architecture (UX closure)

- **One page**, **one shared form**, **one Target URL**, **one active mode**.
- Mode selector (accessible segmented control) under the page intro:
  - **Free preview** — CTA “Start readiness audit” → `POST /api/v1/audits`
  - **Paid audit — X Layer testnet** — same form values → payment panel → `POST /asp/v1/audit`
- **Active mode visual:** dark charcoal background, white title, light supporting text (clear without hover). Inactive segments stay light/neutral.
- Switching mode **preserves** target URL, service name, description, and consent.
- Free mode: context sidebar (requirements + what you get); **no** wallet/payment controls.
- Paid mode: payment panel replaces free context (TESTNET badge, network/CAIP-2, asset, amount, recipient, expiry, operation, status, actions).
- Payment errors and progress live **inside** the payment panel (no duplicate Target URL; no standalone persistent failure card under a second form).
- Paid actions gated until form is valid **and** consent is checked.
- Mobile: mode → form → payment/context; no duplicated fields; safe wrap for long URLs/addresses.

### Payment / wallet rules

- Default: `X402_ENABLED=false` — paid route returns safe 503; free path still works.
- Wallet connect is **user-initiated only** (no auto-connect). Wrong chain offers switch to X Layer testnet (1952).
- Authorization built via official ExactEvmScheme buyer in `@agentlint/payments/browser`.
- **BigInt transport:** ExactEvmScheme uses BigInt for EIP-712 uint256 fields; `createEip1193BuyerSigner` serializes typed-data with a scoped `stringifyJsonSafe` (BigInt → decimal string) for `eth_signTypedData_v4`. No `Number(bigint)`, no `BigInt.prototype.toJSON` patch.
- **PAYMENT-SIGNATURE encoding (browser-safe):** JSON-safe stringify → UTF-8 → standard Base64 → Base64URL (`encodeUtf8ToBase64Url`). Never `Buffer.toString("base64url")` (throws `Unknown encoding: base64url` under common browser Buffer polyfills).
- Settlement pending: **“Payment is still being confirmed. Do not pay again.”**
- Idempotency-Key required; refresh restores server state; duplicate click locked while active.
- Never renders raw authorization/signature; never requests seed/private key; never sends OKX credentials to browser.
- Live facilitator acceptance **not claimed** until manual testnet review.
- See `docs/X402_PAYMENTS.md` and `docs/internal/PHASE_7_X402_XLAYER_COMPATIBILITY.md`.
