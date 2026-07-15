# Phase 8 Manual Operational Test

**Status:** Pending product-owner operational + security review
**Phase 8 implementation:** automated security closure complete (`5c4f4b9`) — **READY_FOR_MANUAL_OPERATIONAL_REVIEW**.
**Do not mark Phase 8 ACCEPTED until this checklist is complete.** Do not begin Phase 9.

## Prerequisites

- Local API + Postgres + Redis running
- Set a **strong** local `OPERATOR_TOKEN` (64 hex or ≥43 base64url of 32 random bytes) in `.env`
- Do **not** use weak tokens like `"a".repeat(32)`
- Do **not** run retention apply against non-disposable data
- No live mainnet payment; no automated internet scan of third parties without consent

## Operator authentication

1. [ ] Missing token → all `/internal/v1/operations/*` → **404**
2. [ ] Invalid token → **404**
3. [ ] Weak token (`a`×32) → surface disabled / **404**
4. [ ] Malformed `Authorization` (Basic / incomplete Bearer) → **404**
5. [ ] Duplicate Authorization headers → **404**
6. [ ] Query `?token=` rejected → **404**
7. [ ] Valid strong token → **200** status with `Cache-Control: no-store`
8. [ ] Operator rate limit: after many invalid attempts still **404** (not 429 enumeration)

## Controls / multi-instance

9. [ ] CAS conflict: stale `expectedVersion` → **409** `VERSION_CONFLICT`
10. [ ] Two API processes: pause free intake on A → B immediately 503 on create (no multi-second allow window)
11. [ ] Pause paid intake → new `POST /asp/v1/audit` without signature → **503** (no challenge)
12. [ ] Payment already submitted during pause → verification/reconciliation continues; no second signature request
13. [ ] Execution paused + settled payment → audit attached once; delayed queue; no target HTTP until resume
14. [ ] Resume execution → audit runs exactly once
15. [ ] Restart API → pause state still applied

## Quotas / concurrency

16. [ ] Per-IP create quota returns Retry-After when limited
17. [ ] Per-target create quota
18. [ ] Global outbound concurrency defers jobs without failing audits
19. [ ] Per-host concurrency limit

## Denylist

20. [ ] Exact hostname block → free create `TARGET_NOT_AVAILABLE`
21. [ ] Suffix rule does not match `notexample.com` for `example.com`
22. [ ] Disable/remove rule restores availability
23. [ ] Newly denied target after settle: no re-pay; safe terminal code; payment preserved

## Workers / alerts / readiness

24. [ ] Heartbeats active for audit_queue (and payment workers when x402 on)
25. [ ] Stale heartbeat visible after worker stop (age/stale on `/status`)
26. [ ] Alert evaluate once; cooldown prevents flood
27. [ ] `/ready` ready when intentionally paused; `operationalMode` reflects pause
28. [ ] Controls DB failure → not ready (staging simulation)

## Economics / diagnostics

29. [ ] `/economics` shows cost-per-completed-audit (nullable when unknown)
30. [ ] Testnet payment units labeled non-monetary / TESTNET ONLY
31. [ ] `/audit-costs` has no UUID/handle/wallet/URL
32. [ ] `/diagnostics` prefixes only; no secrets
33. [ ] `pnpm ops:metrics` / `pnpm ops:economics` with env token

## Retention

34. [ ] Dry-run: no deletes
35. [ ] Apply missing confirm → rejected
36. [ ] Bounded apply only on seeded disposable data
37. [ ] Active / payment-linked rows preserved

## Public regression

38. [ ] Free UX unchanged when intake open
39. [ ] Paid UX unchanged when intake open (testnet fixtures only)
40. [ ] No public `/admin` or `/metrics`
41. [ ] Health ok; ready ready

## Endpoint readiness vs response hygiene (report hero)

Use controlled local/offline fixtures only — **no** live third-party scan required for this block if local fixtures are available.

42. [ ] Clean **200** → verdict **READY** (or ready with attention); score may be labeled Readiness score; Grade may be prominent
43. [ ] Clean **404** → **NOT READY** primary; HTTP 404 visible; score secondary as **Response hygiene**; no “Grade A readiness” claim
44. [ ] Clean **500** → **NOT READY** primary; server error visible; hygiene score secondary; no green readiness dominance
45. [ ] Safe **redirect → 200** → redirect details (initial/final/hop count) visible; final outcome clear
46. [ ] **401** → **PROTECTED**; authentication copy; hygiene score secondary
47. [ ] **403** → protected/attention per product mapping; not bare Grade A readiness
48. [ ] **429** → **TEMPORARILY UNAVAILABLE**; rate-limit copy
49. [ ] TLS / DNS / connection failure fixtures → **NOT READY** (or blocked for safety for SSRF)
50. [ ] Share/copy summary matches verdict-first hierarchy
51. [ ] Status page after completion shows readiness verdict when available
52. [ ] Paid settled report restoration shows same outcome semantics (fixture/mocked settle only — no new live payment)

## Sign-off

| Role            | Name | Date | Result  |
| --------------- | ---- | ---- | ------- |
| Product owner   |      |      | Pending |
| Security review |      |      | Pending |
