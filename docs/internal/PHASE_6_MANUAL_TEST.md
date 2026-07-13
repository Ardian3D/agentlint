# Phase 6 Manual Product-Owner Checklist

**Status: Completed / Accepted** — product-owner manual functional review signed off **2026-07-14**.

## Setup

1. `docker compose up -d`
2. `pnpm install`
3. `pnpm db:migrate`
4. Start API: `pnpm dev:api`
5. Start web: `pnpm dev:web`
6. Open `http://localhost:3000`

## Checklist

| #   | Step                                                                                          | Pass? | Notes                                                         |
| --- | --------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------- |
| 1   | Landing page loads with hero, how it works, safety, CTA                                       | PASS  | Landing page                                                  |
| 2   | Invalid URL shows a clear form error                                                          | PASS  | URL validation                                                |
| 3   | Local/private URL (e.g. `http://127.0.0.1/`) is rejected                                      | PASS  | Private-target rejection                                      |
| 4   | Credentialed URL is rejected                                                                  | PASS  | URL validation                                                |
| 5   | Query URL (e.g. `https://example.com/path?api_key=x` or `?foo=bar`) is rejected               | PASS  | URL validation                                                |
| 6   | Fragment URL (e.g. `https://example.com/path#x`) is rejected                                  | PASS  | URL validation                                                |
| 7   | Valid public path-only URL enters processing state                                            | PASS  | Valid audit submission and report flow                        |
| 8   | Same Idempotency-Key returns the same public handle                                           | PASS  | Valid audit submission and report flow                        |
| 9   | Completed report shows score and grade as text                                                | PASS  | Score, grade, category breakdown, findings                    |
| 10  | Category breakdown is visible                                                                 | PASS  | Score, grade, category breakdown, findings                    |
| 11  | Findings are readable and grouped                                                             | PASS  | Score, grade, category breakdown, findings                    |
| 12  | No raw secrets / response bodies / raw query visible                                          | PASS  | Security review                                               |
| 13  | AI section is labeled advisory / non-scoring (or unavailable)                                 | PASS  | AI advisory separation                                        |
| 14  | AI pending state is honest (if AI enabled mid-run)                                            | PASS  | AI advisory separation                                        |
| 15  | AI failed/skipped still shows deterministic report                                            | PASS  | AI failed report state                                        |
| 16  | Rejected / timeout / failed states are honest                                                 | PASS  | Rejected state; Timeout state                                 |
| 17  | Unknown public handle returns not found                                                       | PASS  | Report unavailable state                                      |
| 18  | Private report is not publicly accessible                                                     | PASS  | Security review                                               |
| 19  | Share link copies unlisted URL using opaque handle only (no internal UUID)                    | PASS  | Opaque share link                                             |
| 20  | Status/report responses include noindex / no-store (or equivalent) security headers           | PASS  | Security/noindex headers                                      |
| 21  | Rate-limit response is clear (429 + Retry-After when limited)                                 | PASS  | Covered by validated automated tests                          |
| 22  | API unavailable / 503 creation path is honest (e.g. Redis down)                               | PASS  | Redis-down audit creation 503                                 |
| 23  | Redis unavailable: create fails closed (no new audit); status/report read behavior documented | PASS  | Redis-down audit creation 503                                 |
| 24  | Stop/restart worker while a seeded test job is processing                                     | PASS  | Queue/worker recovery — covered by validated automated tests  |
| 25  | After worker restart, job recovers or reaches a safe terminal state                           | PASS  | Queue/worker recovery — covered by validated automated tests  |
| 26  | No permanent pending/running audit after recovery window                                      | PASS  | Queue/worker recovery — covered by validated automated tests  |
| 27  | Mobile width (~360px) has no horizontal scroll                                                | PASS  | Mobile 390px / 360px; Desktop responsive design               |
| 28  | Keyboard can reach form fields and submit                                                     | PASS  | Keyboard and accessibility review                             |
| 29  | Visual / copy feedback                                                                        | PASS  | See `PHASE_6_VISUAL_REVIEW.md` (composite reference board V3) |
| 30  | Ready for Phase 7? (payment) — only after this review                                         | PASS  | Overall product-owner decision: **ACCEPT**                    |

## Product-owner decision

- [x] **Accepted**
- [ ] Pending product-owner manual review
- [ ] Changes requested

Reviewer: Product owner  
Date: **2026-07-14**

### Sign-off summary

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
