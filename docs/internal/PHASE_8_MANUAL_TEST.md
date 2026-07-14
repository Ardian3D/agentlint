# Phase 8 Manual Operational Test

**Status:** Pending product-owner / security review  
**Automated:** Implemented

## Prerequisites

- `docker compose up -d` (Postgres + Redis)
- `pnpm install && pnpm db:migrate`
- Set a strong local `OPERATOR_TOKEN` (≥32 chars) in `.env` for operator checks
- Do **not** enable live mainnet payments

## Checklist

1. [ ] `GET /health` → ok
2. [ ] `GET /ready` → ready; `operations.operatorSurfaceEnabled` reflects token config
3. [ ] Without token: `GET /internal/v1/operations/status` → **404**
4. [ ] With valid token: status shows controls + version
5. [ ] Pause free intake → `POST /api/v1/audits` → **503** `INTAKE_PAUSED` + Retry-After; no new row
6. [ ] Existing audit status/report still readable
7. [ ] Pause paid intake → new `POST /asp/v1/audit` without signature → **503** (no challenge)
8. [ ] Existing settlement_pending / settled paths still reconcile (no double charge)
9. [ ] Pause execution → jobs remain queued; no target HTTP; audits not failed for pause
10. [ ] Resume execution → jobs drain
11. [ ] Add denylist hostname → free create → `TARGET_NOT_AVAILABLE`
12. [ ] Paid challenge for denied host rejected before payment
13. [ ] Metrics JSON has no URLs / wallets / secrets
14. [ ] Retention dry-run changes nothing
15. [ ] Bounded retention apply on disposable seed only
16. [ ] Restart API → control pause state survives
17. [ ] Free + paid public UX unchanged when controls open
18. [ ] No public `/admin` or `/metrics`
19. [ ] Mobile/public accessibility regression smoke

## Sign-off

| Role            | Date | Result  |
| --------------- | ---- | ------- |
| Product owner   |      | Pending |
| Security review |      | Pending |
