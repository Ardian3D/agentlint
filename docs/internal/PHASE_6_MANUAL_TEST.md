# Phase 6 Manual Product-Owner Checklist

Use plain language. Keep this review **pending** until you complete it.

## Setup

1. `docker compose up -d`
2. `pnpm install`
3. `pnpm db:migrate`
4. Start API: `pnpm dev:api`
5. Start web: `pnpm dev:web`
6. Open `http://localhost:3000`

## Checklist

| #   | Step                                                                                          | Pass? | Notes |
| --- | --------------------------------------------------------------------------------------------- | ----- | ----- |
| 1   | Landing page loads with hero, how it works, safety, CTA                                       |       |       |
| 2   | Invalid URL shows a clear form error                                                          |       |       |
| 3   | Local/private URL (e.g. `http://127.0.0.1/`) is rejected                                      |       |       |
| 4   | Credentialed URL is rejected                                                                  |       |       |
| 5   | Query URL (e.g. `https://example.com/path?api_key=x` or `?foo=bar`) is rejected               |       |       |
| 6   | Fragment URL (e.g. `https://example.com/path#x`) is rejected                                  |       |       |
| 7   | Valid public path-only URL enters processing state                                            |       |       |
| 8   | Same Idempotency-Key returns the same public handle                                           |       |       |
| 9   | Completed report shows score and grade as text                                                |       |       |
| 10  | Category breakdown is visible                                                                 |       |       |
| 11  | Findings are readable and grouped                                                             |       |       |
| 12  | No raw secrets / response bodies / raw query visible                                          |       |       |
| 13  | AI section is labeled advisory / non-scoring (or unavailable)                                 |       |       |
| 14  | AI pending state is honest (if AI enabled mid-run)                                            |       |       |
| 15  | AI failed/skipped still shows deterministic report                                            |       |       |
| 16  | Rejected / timeout / failed states are honest                                                 |       |       |
| 17  | Unknown public handle returns not found                                                       |       |       |
| 18  | Private report is not publicly accessible                                                     |       |       |
| 19  | Share link copies unlisted URL using opaque handle only (no internal UUID)                    |       |       |
| 20  | Status/report responses include noindex / no-store (or equivalent) security headers           |       |       |
| 21  | Rate-limit response is clear (429 + Retry-After when limited)                                 |       |       |
| 22  | API unavailable / 503 creation path is honest (e.g. Redis down)                               |       |       |
| 23  | Redis unavailable: create fails closed (no new audit); status/report read behavior documented |       |       |
| 24  | Stop/restart worker while a seeded test job is processing                                     |       |       |
| 25  | After worker restart, job recovers or reaches a safe terminal state                           |       |       |
| 26  | No permanent pending/running audit after recovery window                                      |       |       |
| 27  | Mobile width (~360px) has no horizontal scroll                                                |       |       |
| 28  | Keyboard can reach form fields and submit                                                     |       |       |
| 29  | Visual / copy feedback                                                                        |       |       |
| 30  | Ready for Phase 7? (payment) — only after this review                                         |       |       |

## Product-owner decision

- [ ] **Pending** product-owner manual review
- [ ] Accepted
- [ ] Changes requested

Reviewer: _______________  
Date: _______________
