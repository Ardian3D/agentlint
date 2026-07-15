# Phase 9 Implementation Plan — Hardening and Production Deployment

**Status:** Planning in progress — **not complete / not ACCEPTED**  
**Started:** 2026-07-16  
**PRD:** `PRD_AGENTLINT.md` § Phase 9: Hardening and Production Deployment  
**Baseline (do not reopen unless production blocker):**

| Item                      | Value                                       |
| ------------------------- | ------------------------------------------- |
| Phase 8 status            | **ACCEPTED**                                |
| Final accepted source SHA | `dfd0894334282e2f21109ee77000c87f270144a8`  |
| Phase 8 docs sign-off     | `b1f392a871ccfdb0bc584b1486bf7bdc69bfd163`  |
| Phase 9 deployment        | **Not started** (plan only in first commit) |
| Push / remote             | **None**                                    |

Public product surfaces must never mention hackathon, competition, submission, judges, prizes, or awards.

---

## 1. Exact Phase 9 scope from the PRD

### Objective

> Deploy a stable release and remove release blockers.

### PRD tasks

1. Run complete test suite
2. Run dependency audit
3. Review environment variables
4. Configure production database
5. Configure Redis
6. Deploy web and API
7. Configure domains and HTTPS
8. Configure CORS
9. Configure observability
10. Run smoke tests
11. Run security test matrix against production-safe fixtures
12. Verify rollback
13. Freeze MVP scope

### PRD deliverables

- Production URLs
- Deployment guide
- Smoke-test log
- Release tag
- `reports/PHASE_9_REPORT.md`

### PRD acceptance criteria

- All required CI checks pass
- Production health and readiness pass
- Public report works
- A2MCP paid call works
- No critical or high dependency vulnerabilities remain without documented mitigation
- Rollback steps are documented
- Audit engine rejects production SSRF test cases

### Explicit non-goals for Phase 9 planning

- Phase 10 listing / demo / social / marketplace submission
- Phase 11 optional features
- Unrelated product features
- Automatic live payment, wallet signature, or unapproved live DeepSeek call
- Automatic production deploy or `git push`
- Reopening accepted Phase 8 behavior without a proven production blocker

---

## 2. Planning vs execution stages

| Stage                      | Goal                                                                         | Status                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **P9-A Planning**          | Architecture, env inventory, runbooks, smoke/launch checklists, risk updates | **Done** (plan docs)                                                                                       |
| **P9-B Packaging**         | Production Dockerfiles, lifecycle, compose, packaging validate               | **Done** (`799b094…`)                                                                                      |
| **P9-C Dependency audit**  | Inventory, pnpm audit, image scan, SBOM, licenses, secret scan               | **BLOCKED** — app audit closed; final image Trivy/SBOM blocked on Docker engine 500 (see DEPENDENCY_AUDIT) |
| **P9-D Staging deploy**    | Real host env, TLS, smoke tests (no live payment unless separately approved) | Not started                                                                                                |
| **P9-E Production launch** | Controlled launch, paid smoke if approved, release tag, PHASE_9_REPORT       | Not started                                                                                                |
| **Acceptance**             | Product-owner + security sign-off                                            | Not started                                                                                                |

Do **not** mark Phase 9 complete during planning.

---

## 3. Production architecture (summary)

Canonical detail: `docs/PRODUCTION_ARCHITECTURE.md`.

**Recommended simplest model that preserves security guarantees:**

| Service                 | Role                                               | Public?                                     |
| ----------------------- | -------------------------------------------------- | ------------------------------------------- |
| **Web** (Next.js 16)    | Product UI; browser-safe env only                  | Yes (HTTPS)                                 |
| **API** (Express)       | HTTP API + embedded audit/payment workers (MVP)    | Yes API only (HTTPS); `/internal/*` private |
| **PostgreSQL 16**       | System of record                                   | Private network                             |
| **Redis 7**             | Queue, rate limits, heartbeats, concurrency leases | Private network                             |
| **Operator CLI**        | `pnpm ops:*` against private API with bearer token | Operator host only                          |
| **Scheduled retention** | Operator-triggered or cron with dry-run first      | Private                                     |

**MVP decision:** Keep workers co-located with the API process (current `server.ts` starts job queue + payment worker). Document scale-out path: separate worker process with same image, `startWorker` only / HTTP disabled later if needed. Do **not** assume web can host workers.

---

## 4. Implementation sequence

1. **Freeze baseline** — document Phase 8 SHAs (done).
2. **Env inventory + `.env.production.example`** — placeholders only (done in planning).
3. **Architecture + runbooks** — deploy, rollback, backup/restore, smoke, launch (done in planning).
4. **Proven hardening only** — e.g. production CSP `connect-src` from `NEXT_PUBLIC_API_BASE_URL` (started).
5. **Packaging (Phase 9-B)** — multi-stage Dockerfiles (`docker/Dockerfile.{api,web,migrate}`), packaging compose, graceful shutdown, `pnpm packaging:validate`. Workers co-located; API replica count = 1 MVP.
6. **Dependency audit (Phase 9-C)** — `docs/internal/DEPENDENCY_AUDIT.md`, SBOM, secret scan, image Trivy; upgrade drizzle-orm / pin ws; strip npm from runtime images. Re-run `pnpm supply-chain:scan-images` when Docker healthy.
7. **Staging** — migrate → API → web → smoke checklist.
8. **Optional separate approvals** — live DeepSeek, live testnet payment.
9. **Production cutover** — launch checklist; freeze MVP.
10. **PHASE_9_REPORT + release tag** — only after acceptance criteria met.

---

## 5. Validation plan (every hardening PR)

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

Optional fixtures (no live network):

```bash
pnpm audit:fixture
pnpm ai:fixture
pnpm x402:fixture
pnpm ops:fixture
```

**Forbidden in automated Phase 9 CI/planning:** live payment, wallet signature, live DeepSeek unless explicitly approved manual verification.

---

## 6. Document map

| Document                                    | Purpose                                     |
| ------------------------------------------- | ------------------------------------------- |
| `docs/internal/PHASE_9_PLAN.md`             | This plan                                   |
| `docs/PRODUCTION_ARCHITECTURE.md`           | Service boundaries, ports, scaling          |
| `docs/ENV_PRODUCTION.md`                    | Secret inventory classification             |
| `.env.production.example`                   | Placeholders only                           |
| `docs/DEPLOYMENT.md`                        | Deploy order, probes, CORS, TLS             |
| `docs/ROLLBACK.md`                          | Rollback triggers and steps                 |
| `docs/BACKUP_RESTORE.md`                    | Postgres backup/restore; Redis expectations |
| `docs/internal/PHASE_9_SMOKE_TEST.md`       | No-payment smoke checklist                  |
| `docs/internal/PHASE_9_LAUNCH_CHECKLIST.md` | Controlled launch gate                      |
| `reports/PHASE_9_REPORT.md`                 | Status: planning (not ACCEPTED)             |
| `docs/RISK_REGISTER.md`                     | Phase 9 residual risks                      |

---

## 7. Risks and rollback (summary)

- **Forward-only migrations** — backup before migrate; no automatic destructive down migrations.
- **Web/API schema compatibility** — deploy API (after migrate) before web when DTO expands; avoid dual-write breakage.
- **Workers in API process** — rolling restart may briefly pause processing; leases reclaim jobs.
- **x402 remains testnet-default** until separate PO mainnet approval.
- **AI optional** — deterministic path never blocked; DB kill switch `aiEnrichmentEnabled`.
- Full procedures: `docs/ROLLBACK.md`, `docs/BACKUP_RESTORE.md`.

---

## 8. Exit criteria for Phase 9 ACCEPTED (future)

All PRD acceptance criteria +:

- Smoke-test log attached
- Production URLs recorded
- Dependency audit documented
- Public-copy scan green
- No secrets in browser bundle
- Phase 8 controls still authoritative
- Product-owner + security sign-off dates recorded
- Phase 10 not started until Phase 9 accepted
