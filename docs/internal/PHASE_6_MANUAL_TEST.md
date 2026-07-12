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

| #   | Step                                                          | Pass? | Notes |
| --- | ------------------------------------------------------------- | ----- | ----- |
| 1   | Landing page loads with hero, how it works, safety, CTA       |       |       |
| 2   | Invalid URL shows a clear form error                          |       |       |
| 3   | Local/private URL (e.g. `http://127.0.0.1/`) is rejected      |       |       |
| 4   | Credentialed URL is rejected                                  |       |       |
| 5   | Valid public URL enters processing state                      |       |       |
| 6   | Completed report shows score and grade as text                |       |       |
| 7   | Category breakdown is visible                                 |       |       |
| 8   | Findings are readable and grouped                             |       |       |
| 9   | No raw secrets / response bodies visible                      |       |       |
| 10  | AI section is labeled advisory / non-scoring (or unavailable) |       |       |
| 11  | AI failed/skipped still shows deterministic report            |       |       |
| 12  | Rejected / timeout / failed states are honest                 |       |       |
| 13  | Share link copies unlisted URL (opaque handle)                |       |       |
| 14  | Mobile width (~360px) has no horizontal scroll                |       |       |
| 15  | Keyboard can reach form fields and submit                     |       |       |
| 16  | Visual / copy feedback                                        |       |       |
| 17  | Ready for Phase 7? (payment) — only after this review         |       |       |

## Product-owner decision

- [ ] **Pending** product-owner manual review
- [ ] Accepted
- [ ] Changes requested

Reviewer: _______________  
Date: _______________
