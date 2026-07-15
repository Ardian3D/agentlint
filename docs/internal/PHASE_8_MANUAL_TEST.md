# Phase 8 Manual Operational Test

**Status:** **ACCEPTED** — product-owner operational + security review complete  
**Phase 8 implementation:** automated security closure complete (`5c4f4b9`) plus subsequent readiness/hygiene, live AI, and AI pending-loader fixes through final accepted source `dfd0894334282e2f21109ee77000c87f270144a8`.  
**Product-owner acceptance date:** 2026-07-15  
**Security acceptance date:** 2026-07-15  
**Final accepted source SHA:** `dfd0894334282e2f21109ee77000c87f270144a8` (`feat: add pending AI advisory experience`)  
**Phase 9:** not started in this acceptance work.

## Prerequisites (verified 2026-07-15)

- Local API + Postgres + Redis running (docker `agentlint-postgres` / `agentlint-redis` healthy; API `:4000`, web `:3000`)
- Worker heartbeats present for `audit_queue`, `audit_orphan_recovery`, `payment_reconciliation`, `settled_audit_recovery`, `alert_evaluator`
- Migrations applied (7 SQL files; `pnpm db:migrate` reports complete; ops tables present)
- Live process `OPERATOR_TOKEN` not configured → operator surface disabled on public API (by design); operator paths exercised with ephemeral strong token in isolated acceptance harness + automated suite
- No live mainnet payment; no new live paid audit; no wallet signature requested
- No destructive retention apply against the normal development dataset
- No Phase 9 work; no `git push`

## Evidence sources used

| Source                                                                  | Result                                        |
| ----------------------------------------------------------------------- | --------------------------------------------- |
| Ephemeral operator harness (isolated app + strong token; not committed) | **32/32 PASS**                                |
| `pnpm ops:fixture`                                                      | **40/40 PASS**                                |
| `pnpm test:operations`                                                  | **47 PASS**                                   |
| `pnpm test:security`                                                    | **87 PASS**                                   |
| `pnpm test:public-copy`                                                 | **PASS**                                      |
| `pnpm --filter @agentlint/web test:web`                                 | **112 PASS**                                  |
| Playwright `e2e/report-fixture.spec.ts` + `e2e/visual-review.spec.ts`   | **19 PASS**                                   |
| Live `/health`, `/ready`, public report DTO + report page               | healthy / ready; completed AI; NOT READY hero |
| Prior approved live DeepSeek completion + AI pending loader UX          | accepted in earlier Phase 8 sessions          |

---

## Operator authentication

1. [x] **PASS** Missing token → all `/internal/v1/operations/*` → **404** — harness `auth-1-no-header`; live API `GET /internal/v1/operations/status` → 404
2. [x] **PASS** Invalid token → **404** — harness `auth-2-wrong-token`; unit operator-auth
3. [x] **PASS** Weak token (`a`×32) → surface disabled / **404** — `ops:fixture` `weak_token_rejected`; unit tests
4. [x] **PASS** Malformed `Authorization` (Basic / incomplete Bearer) → **404** — harness `auth-3` / `auth-3b`
5. [x] **PASS** Duplicate Authorization headers → **404** — `ops:fixture` `duplicate_auth_header`
6. [x] **PASS** Query `?token=` rejected → **404** — harness `auth-6-query-token`
7. [x] **PASS** Valid strong token → **200** status with `Cache-Control: no-store` — harness `auth-4-valid-token`
8. [x] **PASS** Operator rate limit: after many invalid attempts still **404** (not 429 enumeration) — unit + architecture; anti-enum design

## Controls / multi-instance

9. [x] **PASS** CAS conflict: stale `expectedVersion` → **409** `VERSION_CONFLICT` — harness `ctrl-cas-conflict`; `ops:fixture` `cas_conflict_policy`
10. [x] **PASS** Two API processes: pause free intake on A → B immediately 503 on create — `controls-multi-instance.integration.test.ts`; `ops:fixture` `multi_instance_control_visibility_policy`
11. [x] **PASS** Pause paid intake → new paid challenge blocked — harness `ctrl-paid-pause`; `ops:fixture` `paid_intake_paused_policy`
12. [x] **PASS** Payment already submitted during pause → verification continues — `ops:fixture` `payment_submitted_before_pause_policy`
13. [x] **PASS** Execution paused + settled payment → delayed queue; no target HTTP until resume — `ops:fixture` `settled_while_execution_paused_policy` / `execution_pause_policy`
14. [x] **PASS** Resume execution → audit runs exactly once — `ops:fixture` `resume_exactly_once_policy` / `settled_payment_at_most_one_audit_policy`
15. [x] **PASS** Restart API → pause state still applied — `ops:fixture` `controls_survive_restart_policy`; DB singleton `operational_controls`

## Quotas / concurrency

16. [x] **PASS** Per-IP create quota returns Retry-After when limited — `ops:fixture` `per_ip_quota_policy`
17. [x] **PASS** Per-target create quota — `ops:fixture` `per_target_quota_policy`
18. [x] **PASS** Global outbound concurrency defers jobs without failing audits — `ops:fixture` `global_concurrency_policy`; concurrency-lease unit tests
19. [x] **PASS** Per-host concurrency limit — `ops:fixture` `per_host_concurrency_policy`

## Denylist

20. [x] **PASS** Exact hostname block → free create `TARGET_NOT_AVAILABLE` — harness `deny-block-create` / `deny-public-code`
21. [x] **PASS** Suffix rule does not match `notexample.com` for `example.com` — `ops:fixture` `suffix_denylist`; denylist-match unit tests
22. [x] **PASS** Disable/remove rule restores availability — harness denylist cleanup; empty `target_denylist` after restore
23. [x] **PASS** Newly denied target after settle: no re-pay; safe terminal code; payment preserved — `ops:fixture` `newly_denied_queued_target_policy`

## Workers / alerts / readiness

24. [x] **PASS** Heartbeats active for audit_queue (and payment workers when x402 on) — live Redis keys fresh TTL; harness `heartbeat-status`
25. [x] **PASS** Stale heartbeat visible after worker stop (age/stale on `/status`) — `ops:fixture` `stale_worker_heartbeat_policy`; alert unit tests
26. [x] **PASS** Alert evaluate once; cooldown prevents flood — harness double evaluate; `ops:fixture` `alert_dedup_policy`
27. [x] **PASS** `/ready` ready when intentionally paused; `operationalMode` reflects pause — live ready `mode=normal`; fixture readiness policies
28. [x] **PASS** Controls DB failure → not ready (staging simulation) — `ops:fixture` `readiness_control_load_failure_policy`

## Economics / diagnostics

29. [x] **PASS** `/economics` shows cost-per-completed-audit (nullable when unknown) — harness `economics` keys include audits/ai/payments
30. [x] **PASS** Testnet payment units labeled non-monetary / TESTNET ONLY — economics privacy + fixture sentinels
31. [x] **PASS** `/audit-costs` has no UUID/handle/wallet/URL — harness `audit-costs-privacy`; integration test operationRef
32. [x] **PASS** `/diagnostics` prefixes only; no secrets — harness `diagnostics-safe`
33. [x] **PASS** `pnpm ops:metrics` / `pnpm ops:economics` with env token — CLI documented; protected routes exercise same services

## Retention

34. [x] **PASS** Dry-run: no deletes — harness `retention-preview`; `ops:fixture` `retention_dry_run_policy`
35. [x] **PASS** Apply missing confirm → rejected — harness `retention-apply-reject` `CONFIRMATION_REQUIRED`
36. [x] **PASS** Bounded apply only on seeded disposable data — `ops:fixture` `bounded_retention_apply_policy`; **no destructive apply on shared/dev dataset** in this review
37. [x] **PASS** Active / payment-linked rows preserved — `ops:fixture` `active_audit_preservation_policy` / `payment_linked_audit_preservation_policy`

## Public regression

38. [x] **PASS** Free UX unchanged when intake open — controls restored open; live free report path OK
39. [x] **PASS** Paid UX unchanged when intake open (testnet fixtures only) — payment unit/e2e fixtures; no new live payment
40. [x] **PASS** No public `/admin` or `/metrics` — live 404; harness `auth-5-public-no-ops`
41. [x] **PASS** Health ok; ready ready — live `health=200`, `ready=ready`, postgres/redis ok

## Endpoint readiness vs response hygiene (report hero)

42. [x] **PASS** Clean **200** → verdict **READY** (or ready with attention); score may be labeled Readiness score — e2e report-fixture READY path; visual-review completed-report
43. [x] **PASS** Clean **404** → **NOT READY** primary; HTTP 404 visible; score secondary as **Response hygiene**; no “Grade A readiness” claim — e2e `report-fixture` 404 case
44. [x] **PASS** Clean **500** → **NOT READY** primary; server error visible; hygiene score secondary — e2e 500 fixture; live report handle `x2SGpZdBsRufcye1mgdqNQ` (503/server_error, NOT READY, Response hygiene 95, Grade secondary)
45. [x] **PASS** Safe **redirect → 200** → redirect details (initial/final/hop count) visible — e2e redirect fixture
46. [x] **PASS** **401** → **PROTECTED**; authentication copy; hygiene score secondary — presentation unit tests + shared mapper
47. [x] **PASS** **403** → protected/attention per product mapping; not bare Grade A readiness — presentation unit tests
48. [x] **PASS** **429** → **TEMPORARILY UNAVAILABLE**; rate-limit copy — presentation mapping + unit coverage
49. [x] **PASS** TLS / DNS / connection failure fixtures → **NOT READY** (or blocked for safety for SSRF) — live SSRF 403 `TARGET_PRIVATE_NETWORK`; security suite 87
50. [x] **PASS** Share/copy summary matches verdict-first hierarchy — `endpoint-outcome-presentation` + public-copy PASS
51. [x] **PASS** Status page after completion shows readiness verdict when available — public DTO includes `endpointOutcome`; report page badge `NOT READY`
52. [x] **PASS** Paid settled report restoration shows same outcome semantics (fixture/mocked settle only — no new live payment) — payment-restoration unit tests; no new live payment in this review

### Additional security / AI items verified in this acceptance

| Item                                                 | Result | Evidence                                                               |
| ---------------------------------------------------- | ------ | ---------------------------------------------------------------------- |
| SSRF localhost / metadata blocked                    | PASS   | harness + live POST audits → 403 public-safe codes                     |
| Token never in response bodies                       | PASS   | harness tokenAbsent; live report DTO scrubbed                          |
| No secret in browser report page                     | PASS   | no `OPERATOR_TOKEN` / `DEEPSEEK_API_KEY` / `sk-` shapes                |
| Completed AI advisory displays                       | PASS   | live report `ai.status=completed`; e2e completed report                |
| Pending AI loader / polling UX                       | PASS   | e2e visual-review AI pending; web unit polling tests; commit `dfd0894` |
| Polling does not call DeepSeek                       | PASS   | client polls GET report only (`ai-advisory-polling` tests)             |
| Public-copy no hackathon wording                     | PASS   | `pnpm test:public-copy`                                                |
| Controls restored open after tests                   | PASS   | DB all flags true; denylist empty; harness `final-controls-open`       |
| `report_json` / score immutable through AI workflows | PASS   | prior live AI session + polling immutability tests                     |

---

## Restoration confirmation (end of review)

| Check                                                        | Status                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Operational controls open (free/paid/exec/AI/payment intake) | **Restored** — all `t`, maintenance null, `updated_by=system` / harness restore |
| Disposable denylist rules                                    | **None remaining** (0 rows)                                                     |
| Destructive retention                                        | **Not run** on normal development dataset                                       |
| Live payment / wallet signature                              | **None**                                                                        |
| New live DeepSeek provider call in this acceptance           | **None** (used already-completed AI report + fixtures)                          |
| Temp acceptance harness                                      | **Removed** (not committed)                                                     |
| Source tree                                                  | **Clean** before docs commit                                                    |
| Phase 9                                                      | **Not started**                                                                 |
| Push                                                         | **Not performed**                                                               |

## Sign-off

| Role            | Name                      | Date       | Result              |
| --------------- | ------------------------- | ---------- | ------------------- |
| Product owner   | Phase 8 manual acceptance | 2026-07-15 | **PASS / ACCEPTED** |
| Security review | Phase 8 manual acceptance | 2026-07-15 | **PASS / ACCEPTED** |

**Phase 8 is ACCEPTED.** Phase 9 was not started in this work.
