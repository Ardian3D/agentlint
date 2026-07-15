# Phase 9 Report: Hardening and Production Deployment

## 1. Phase Status

| Field                       | Value                                                     |
| --------------------------- | --------------------------------------------------------- |
| **Status**                  | **Planning in progress** — not complete, **not ACCEPTED** |
| **Started**                 | 2026-07-16                                                |
| **Phase 8 baseline source** | `dfd0894334282e2f21109ee77000c87f270144a8`                |
| **Phase 8 docs sign-off**   | `b1f392a871ccfdb0bc584b1486bf7bdc69bfd163`                |
| **Deployment**              | **Not performed**                                         |
| **Push / remote**           | **None**                                                  |
| **Live payment**            | **None**                                                  |
| **Live provider call**      | **None** in this planning work                            |

Do not mark Phase 9 ACCEPTED until PRD acceptance criteria and launch checklist complete.

## 2. Exact PRD scope

From `PRD_AGENTLINT.md` — **Phase 9: Hardening and Production Deployment**:

- **Objective:** Deploy a stable release and remove release blockers.
- **Tasks:** complete test suite; dependency audit; env review; production DB/Redis; deploy web/API; domains/HTTPS; CORS; observability; smoke tests; security matrix; rollback verify; freeze MVP.
- **Deliverables:** production URLs; deployment guide; smoke-test log; release tag; this report.
- **Acceptance:** CI green; health/ready; public report; A2MCP paid call; no unmitigated high/critical dependency vulns; rollback documented; SSRF production fixtures rejected.

## 3. Planning deliverables produced

| Deliverable             | Path                                        |
| ----------------------- | ------------------------------------------- |
| Implementation plan     | `docs/internal/PHASE_9_PLAN.md`             |
| Production architecture | `docs/PRODUCTION_ARCHITECTURE.md`           |
| Env / secret inventory  | `docs/ENV_PRODUCTION.md`                    |
| Production env template | `.env.production.example`                   |
| Deployment runbook      | `docs/DEPLOYMENT.md`                        |
| Rollback runbook        | `docs/ROLLBACK.md`                          |
| Backup/restore runbook  | `docs/BACKUP_RESTORE.md`                    |
| Smoke-test checklist    | `docs/internal/PHASE_9_SMOKE_TEST.md`       |
| Launch checklist        | `docs/internal/PHASE_9_LAUNCH_CHECKLIST.md` |
| Risk register updates   | `docs/RISK_REGISTER.md`                     |

## 4. Proposed production architecture (summary)

- **Web:** Next.js 16, public HTTPS, browser-safe env only.
- **API:** Express public HTTPS; `/internal/*` private + operator token.
- **Workers:** Co-located with API process for MVP (audit queue + payment workers when x402 on); Redis leases allow multi-instance.
- **Postgres 16:** durable system of record (private).
- **Redis 7:** queue, limits, heartbeats (private; ephemeral OK).
- **Not one process for web+API+workers.**

Detail: `docs/PRODUCTION_ARCHITECTURE.md`.

## 5. Production blockers found

| ID  | Issue                                                  | Severity                          | Action                                                                                    |
| --- | ------------------------------------------------------ | --------------------------------- | ----------------------------------------------------------------------------------------- |
| B1  | Web CSP `connect-src` hard-coded to localhost API only | High for production browser calls | **Fixed in planning PR:** derive from `NEXT_PUBLIC_API_BASE_URL`; localhost only non-prod |
| B2  | No production Dockerfiles / host manifests             | Medium                            | Planned P9-B packaging                                                                    |
| B3  | No separate worker entrypoint                          | Low (MVP co-location accepted)    | Documented scale-out path                                                                 |
| B4  | Dependency audit not yet run in Phase 9                | Medium                            | Required before ACCEPTED                                                                  |
| B5  | Production URLs / TLS not provisioned                  | Expected at planning              | Staging/prod later                                                                        |
| B6  | A2MCP paid call not run in production                  | Expected                          | Separate approved smoke                                                                   |

No Phase 8 security gates reopened.

## 6. Environment and secret inventory

See `docs/ENV_PRODUCTION.md` and `.env.production.example` (placeholders only).

Highlights:

- Secrets fail closed (`PERSISTENCE_HASH_SECRET`, x402 credentials when enabled, operator token strength).
- No secrets via `NEXT_PUBLIC_*`.
- AI verified bounds: timeout 30000, total 40000, max tokens 1800.
- x402 remains testnet-default until separate PO mainnet approval.

## 7. Implementation sequence (remaining)

1. Finish packaging (Dockerfiles/CI) as needed
2. Dependency audit + mitigations
3. Staging deploy + smoke log
4. Optional approved live AI / testnet payment smokes
5. Production launch checklist
6. Release tag + Phase 9 acceptance

## 8. Validation plan

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:security
pnpm test:architecture
pnpm test:operations
pnpm test:public-copy
pnpm format:check
pnpm build
```

No live payments or automated live provider calls.

## 9. Risks and rollback

- Forward-only migrations → backup first (`docs/BACKUP_RESTORE.md`).
- App rollback via previous deploy (`docs/ROLLBACK.md`).
- Incident freeze via DB operational controls without redeploy.
- Redis loss recoverable via orphan job recovery.

New residual risks: R-033 (co-located workers), R-034 (missing packaging), R-035 (deploy config drift) — see risk register.

## 10. Security impact of this planning commit

- Documentation only for ops, plus CSP connect-src production fix (security-positive).
- No payment, scoring, or Phase 8 control logic changes.

## 11. Explicit non-actions

- No deployment performed
- No git push / remote configured
- No live payment
- No wallet signature
- No live DeepSeek call
- Phase 9 **not** marked complete or ACCEPTED

## 12. Git

Planning commit message: `docs: define phase 9 production launch plan`  
(plus CSP hardening if included in same commit).
