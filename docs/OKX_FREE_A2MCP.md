# Free A2MCP Marketplace Endpoint — `POST /asp/v1/okx-audit`

Free, agent-callable audit endpoint for listing AgentLint as an ASP on an
A2MCP-compatible marketplace (OKX.AI). **No payment, no wallet, no API
credentials, and no Idempotency-Key are required.** The existing paid x402
endpoint (`POST /asp/v1/audit`) is a separate surface and remains unchanged.

## Endpoint

| | |
|---|---|
| Method | `POST` |
| Path | `/asp/v1/okx-audit` |
| Auth | None (public, rate limited) |
| Content-Type | `application/json` (max body 16 KB) |

## Request body

```json
{
  "targetUrl": "https://example.com"
}
```

`targetUrl` is the only accepted field; unknown fields are rejected
(`400 INVALID_REQUEST`). All existing AgentLint public-target rules apply
unchanged: HTTPS/HTTP only, ports 80/443, no credentials, no query string or
fragment, no IP literals, no localhost/private/link-local/internal hostnames,
DNS/redirect SSRF guards, and the operational target denylist.

## Behavior

A valid request creates a deterministic passive public audit through the same
engine, orchestration, persistence, and queue as the website, then waits
server-side (bounded) for the deterministic result and returns it directly
with HTTP 200. The caller does not poll.

- The wait budget derives from the existing `AUDIT_MAX_TOTAL_MS` audit budget
  (default 25 s) plus a queue-pickup margin, clamped to 10–90 s. **No new
  environment variable is introduced.**
- The deterministic report is authoritative. Optional AI enrichment runs
  after completion and never blocks, fails, or delays this response; the
  `ai` field is non-null only when advisory output already exists.

## Success response (HTTP 200)

```json
{
  "status": "completed",
  "service": "AgentLint",
  "target": {
    "url": "https://example.com/",
    "hostname": "example.com"
  },
  "result": {
    "publicHandle": "opaque-public-handle",
    "score": 99,
    "grade": "A",
    "scoreLabel": "readiness_score",
    "scoreMeaning": "…",
    "deterministic": true,
    "readinessVerdict": "ready",
    "endpointOutcome": {
      "endpointOutcome": "success",
      "readinessVerdict": "ready",
      "initialHttpStatus": 200,
      "finalHttpStatus": 200,
      "redirectCount": 0,
      "outcomeReasonCode": "HTTP_200",
      "outcomeLabel": "…",
      "outcomeExplanation": "…",
      "httpStatusLabel": "200 OK",
      "scoreLabel": "readiness_score",
      "scoreMeaning": "…"
    },
    "scoreBreakdown": {
      "reliability": 30,
      "apiCorrectness": 20,
      "securityHygiene": 20,
      "agentUsability": 15,
      "marketplaceReadiness": 14,
      "capsApplied": [],
      "scoreVersion": "score-v1"
    },
    "findings": [],
    "limitations": ["Passive public audit only."],
    "samplingSummary": { "sampleCount": 1, "medianTotalMs": 10, "p95TotalMs": 10 },
    "engineVersion": "audit-engine-v1",
    "scoreVersion": "score-v1",
    "generatedAt": "2026-07-17T00:00:00.000Z",
    "reportUrl": "https://agentlint.aimlabs.web.id/reports/opaque-public-handle"
  },
  "ai": null,
  "meta": { "requestId": "…" }
}
```

Field names follow the existing public report contract
(`publicReportViewSchema` / `publicEndpointOutcomeViewSchema` in
`@agentlint/shared`). The response contains only the opaque public handle and
public report URL — never internal database UUIDs, payment requirement IDs,
operator tokens, AI prompts, API secrets, or infrastructure details.

## Error responses

Stable JSON envelope: `{ "error": { "code", "message", "details"? }, "meta": { "requestId" } }`.

| HTTP | `error.code` | When |
|---|---|---|
| 400 | `INVALID_REQUEST` | Malformed body, missing/unknown fields |
| 400 | `PUBLIC_URL_INVALID` / `INVALID_TARGET_URL` | Malformed or unsupported target URL |
| 400 | `PUBLIC_URL_QUERY_NOT_ALLOWED` | Query string or fragment in the URL |
| 400 | `PUBLIC_URL_CREDENTIALS_NOT_ALLOWED` | Embedded credentials in the URL |
| 400 | `REQUEST_BODY_TOO_LARGE` | Body over the 16 KB limit |
| 403 | `TARGET_PRIVATE_NETWORK` | IP literal / private, loopback, or link-local address |
| 403 | `TARGET_BLOCKED` | Safety policy rejected the target (details.reason carries a short code) |
| 403 | `TARGET_NOT_AVAILABLE` | Operational denylist |
| 429 | `RATE_LIMITED` | Per-IP or shared create limits exceeded (`Retry-After` set) |
| 502 | `AUDIT_FAILED` | Audit execution failed (details.reason carries a short code) |
| 503 | `INTAKE_PAUSED` / `QUEUE_UNAVAILABLE` / `RATE_LIMIT_UNAVAILABLE` | Temporary operational states |
| 504 | `AUDIT_TIMEOUT` | Audit did not complete within the wait window — retry shortly |

Errors never include stack traces, environment values, internal UUIDs,
database information, or raw upstream response bodies.

## Rate limiting

- Dedicated marketplace limit: **8 requests / hour / client IP**
  (`rl:okx:audit:ip`, fail-closed when Redis is unavailable).
- The shared audit-create limits (global per minute, per IP, per target
  hostname) are **deliberately shared** with the website create path so one
  IP cannot multiply its audit quota by mixing surfaces.
- Client IP follows the existing trusted-proxy policy: `X-Forwarded-For` is
  honored only when `TRUST_PROXY` is enabled behind a trusted reverse proxy;
  arbitrary forwarded headers cannot bypass limits.

## curl example

```bash
curl -sS -X POST "https://api.agentlint.example/asp/v1/okx-audit" \
  -H "Content-Type: application/json" \
  -d '{"targetUrl":"https://example.com"}'
```

## Relationship to the paid x402 endpoint

`POST /asp/v1/audit` (paid, x402 V2 on X Layer testnet, requires
`Idempotency-Key` and a `PAYMENT-SIGNATURE` settlement flow) is unchanged and
independent. The free endpoint never returns a `402` challenge, never touches
payment services, and never emits `PAYMENT-REQUIRED` / `PAYMENT-RESPONSE`
headers.
