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

- Required public URL
- Optional service name / description
- Consent that the target is public and authorized

Client validation is UX-only (scheme, credentials, length).
Server validation is the security authority (parse + target safety + rate limits).

## 4. Execution model

1. `POST /api/v1/audits` validates body and creates a **pending** audit via `prepare()`.
2. Returns **202** with opaque `publicHandle` (or **200** for completed idempotent replay).
3. Redis list queue carries a bounded job payload (audit id + request URL for sampling).
4. Worker runs `executePrepared()` without holding a DB transaction across network I/O.
5. On completion, immutable `report_json` is finalized; optional AI enrichment may start afterward.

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

**Fail-open:** if Redis errors during a check, the request is allowed and a safe warning is logged (documented abuse residual risk).

`TRUST_PROXY` must be explicit; arbitrary `X-Forwarded-For` is ignored when false.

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

- x402 / wallets / blockchain
- Login, teams, admin dashboard
- Public searchable report directory
- Ownership verification
- Fixture mode on public API
