# Public Reports

- **Phase:** 6
- **Schema:** `public-report-v1`
- **PRD:** v1.1 §23.6

## 1. Public handle

Each audit receives an opaque `public_handle` at creation:

- 128-bit randomness, base64url (~22 chars)
- Not sequential; not derived from audit UUID
- Used for status (`/audits/:handle`) and report (`/reports/:handle`)
- Report `public_slug` is aligned to the same handle on finalize

Never log the full handle; use a short prefix only.

## 2. Visibility

| Visibility           | Public route access                   |
| -------------------- | ------------------------------------- |
| `unlisted` (default) | Only with correct opaque handle       |
| `public`             | With handle (no directory in Phase 6) |
| `private`            | Always 404 on public routes           |

There is no searchable public report directory in Phase 6.

## 3. Public DTO

`PublicReportView` (`schemaVersion: "public-report-v1"`):

- Product status: `processing | completed | failed | rejected | timed_out`
- Safe target display URL + hostname
- Deterministic score/grade/breakdown (or null while processing)
- Findings without penalties or row IDs
- Limitations + sampling summary
- AI block: `not_requested | pending | completed | failed | skipped`

Never includes: internal audit UUID, DB ids, stacks, raw bodies, raw evidence secrets, idempotency hashes, claim leases, provider errors, raw prompts, payment tokens, raw x402 authorization headers, facilitator responses, or payment intent row ids.

Phase 7 paid create (`POST /asp/v1/audit`) still returns only the public audit DTO + `meta.paymentStatus` / `meta.testnet` after settlement. Reports continue to use the same opaque `publicHandle`.

## 4. Read-time composition

1. Load audit by `public_handle`
2. Load immutable `report_json` when completed
3. Load optional AI enrichment row
4. Compose DTO — **no writes** to `report_json`

## 5. Deterministic / AI separation

- Score, grade, findings are deterministic only
- AI is labeled advisory / non-scoring
- AI failure does not change audit or report status
- UI presentation mapping does not mutate stored AI output

## 6. Redaction

- Public create rejects query strings and fragments entirely (MVP fail-closed)
- Display URLs strip credentials and sensitive query
- Finding evidence uses stored redacted values only
- Public findings omit `penalty`
- Queue jobs use **`audit-job-v2`** safe identifiers only (`auditId`, attempt, …) — never request URLs or query values
- Redis-loss recovery re-enqueues the same identifiers-only payload; never requeues terminal audits

## 7. Caching

- Status: `no-store`
- Unlisted reports: `private, no-store`
- Never share caches keyed only by internal id

## 8. Noindex

Unlisted status and report responses set:

```http
X-Robots-Tag: noindex, nofollow
```

Web routes under `/reports/*` and `/audits/*` also set robots noindex.

## 9. Share links

Share URL form: `{WEB_BASE_URL}/reports/{publicHandle}`

Copy-to-clipboard only; no social auto-posting.

## 10. Error handling

| Case                          | Behavior                            |
| ----------------------------- | ----------------------------------- |
| Unknown handle                | 404                                 |
| Private report                | 404                                 |
| Processing                    | Status `processing`, null score     |
| Rejected / failed / timed out | Honest public message, no internals |

## 11. Test matrix (summary)

- Valid create → opaque handle
- Invalid / credentialed / query / fragment / private targets rejected
- Raw query values never appear in response, logs, DB, Redis jobs, or reports
- Fixture and AI injection fields rejected
- Idempotency reuses same handle
- Private report denied; wrong handle 404; internal UUID as handle 404
- Unlisted report by correct handle only
- Status/report: `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store` / private, `Referrer-Policy`, `X-Content-Type-Options`
- AI composition does not change score
- Architecture: no web→database, no public fixture routes, no public AI mutation, safe queue payload only
