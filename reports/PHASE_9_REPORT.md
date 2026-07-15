# Phase 9 Report: Hardening and Production Deployment

## 1. Phase Status

| Field                       | Value                                                                     |
| --------------------------- | ------------------------------------------------------------------------- |
| **Status**                  | **Phase 9-B packaging complete (local)** — not complete, **not ACCEPTED** |
| **Started**                 | 2026-07-16                                                                |
| **Phase 8 baseline source** | `dfd0894334282e2f21109ee77000c87f270144a8`                                |
| **Phase 8 docs sign-off**   | `b1f392a871ccfdb0bc584b1486bf7bdc69bfd163`                                |
| **Phase 9 planning**        | `c341e9acd384d9c5082051f36a8839c30315b3fb`                                |
| **Deployment**              | **Not performed**                                                         |
| **Push / remote**           | **None**                                                                  |
| **Live payment**            | **None**                                                                  |
| **Live provider call**      | **None**                                                                  |

Do not mark Phase 9 ACCEPTED until PRD acceptance criteria and launch checklist complete.

## 2. Phase 9-B status (Production Packaging and Runtime Hardening)

| Item                          | Status                                                              |
| ----------------------------- | ------------------------------------------------------------------- |
| Runtime entrypoints inventory | Done — see `docs/PRODUCTION_ARCHITECTURE.md`                        |
| Worker topology               | **Option B:** co-located workers; **API replica count = 1** for MVP |
| Dockerfiles                   | `docker/Dockerfile.{api,web,migrate}`                               |
| dockerignore                  | Root `.dockerignore` hardened                                       |
| Graceful shutdown             | `ProcessLifecycle` + SIGTERM drain; readiness 503 during drain      |
| Health / readiness            | Web `/api/health`; API `/health` + `/ready` (deps + drain)          |
| Migration packaging           | `pnpm db:migrate:production` / migrate image — not on API start     |
| Prod-like compose             | `docker/packaging/docker-compose.yml` (local verify only)           |
| Packaging validation          | `pnpm packaging:validate`, `packaging:build`, `packaging:inspect`   |
| Phase 9 ACCEPTED              | **No**                                                              |

## 3. Exact PRD scope

From `PRD_AGENTLINT.md` — **Phase 9: Hardening and Production Deployment**:

- **Objective:** Deploy a stable release and remove release blockers.
- **Tasks:** complete test suite; dependency audit; env review; production DB/Redis; deploy web/API; domains/HTTPS; CORS; observability; smoke tests; security matrix; rollback verify; freeze MVP.
- **Deliverables:** production URLs; deployment guide; smoke-test log; release tag; this report.
- **Acceptance:** CI green; health/ready; public report; A2MCP paid call; no unmitigated high/critical dependency vulns; rollback documented; SSRF production fixtures rejected.

## 4. Planning deliverables (9-A)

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

## 5. Packaging deliverables (9-B)

| Deliverable                | Path / command                                                    |
| -------------------------- | ----------------------------------------------------------------- |
| API image                  | `docker/Dockerfile.api` → `agentlint-api:packaging`               |
| Web image                  | `docker/Dockerfile.web` → `agentlint-web:packaging`               |
| Migrate image              | `docker/Dockerfile.migrate` → `agentlint-migrate:packaging`       |
| Prod-like compose          | `docker/packaging/docker-compose.yml`                             |
| Packaging env example      | `docker/packaging/.env.example`                                   |
| Build / inspect / validate | `pnpm packaging:build`, `packaging:inspect`, `packaging:validate` |
| Lifecycle                  | `apps/api/src/lifecycle.ts`                                       |
| Production migrate         | `pnpm db:migrate:production`                                      |

### Worker topology decision

- **Keep workers co-located** with API (`START_WORKERS=true`).
- **Enforce API replica count = 1** for MVP production (document + host config; no horizontal autoscale).
- Leases make multi-replica claim-safe, but MVP still restricts scale for capacity/restart blast radius (R-033 partially mitigated, **not closed**).
- No dedicated worker image yet; flag ready for future split (`START_WORKERS=false`).

### Migration startup policy

- Migrations run **separately** before app rollout.
- Only **one** migrate process; failure blocks deploy.
- API/web containers **do not** migrate at startup.
- Forward-only; backup first.

## 6. Blockers closed (9-B)

| ID    | Issue                                      | Resolution                                      |
| ----- | ------------------------------------------ | ----------------------------------------------- |
| B2    | No production Dockerfiles / host manifests | Multi-stage Dockerfiles + packaging compose     |
| B1    | CSP localhost-only (9-A)                   | Already fixed from `NEXT_PUBLIC_API_BASE_URL`   |
| —     | Auto-migrate risk on API start             | Documented + enforced: separate migrate command |
| —     | Graceful drain / readiness                 | `ProcessLifecycle` + ready 503 during drain     |
| R-034 | Missing packaging artifacts                | Mitigated in packaging (local)                  |

## 7. Blockers remaining

| ID    | Issue                                             | Severity        |
| ----- | ------------------------------------------------- | --------------- |
| B4    | Dependency audit not yet complete for Phase 9     | Medium          |
| B5    | Production URLs / TLS not provisioned             | Expected        |
| B6    | A2MCP paid call not run in production             | Expected        |
| R-033 | Staging restart/recovery under load not evidenced | Medium residual |
| —     | Full compose up smoke optional; host deploy later | Expected        |
| —     | Phase 9 acceptance / release tag                  | Not started     |

## 8. Validation evidence

Commands run for 9-B packaging (all green):

| Command                   | Result                                             |
| ------------------------- | -------------------------------------------------- |
| `pnpm lint`               | PASS                                               |
| `pnpm typecheck`          | PASS                                               |
| `pnpm test`               | PASS (incl. packaging check + orphan recovery fix) |
| `pnpm test:security`      | PASS                                               |
| `pnpm test:architecture`  | PASS                                               |
| `pnpm test:operations`    | PASS                                               |
| `pnpm test:public-copy`   | PASS                                               |
| `pnpm format:check`       | PASS                                               |
| `pnpm build`              | PASS                                               |
| `pnpm packaging:validate` | **24/24 PASS**                                     |

**Image inventory (local packaging tags):**

| Image   | Tag                           | ≈Size | User        | CMD                       | Port |
| ------- | ----------------------------- | ----- | ----------- | ------------------------- | ---- |
| API     | `agentlint-api:packaging`     | 91MB  | `agentlint` | `node dist/server.js`     | 4000 |
| Web     | `agentlint-web:packaging`     | 90MB  | `agentlint` | `node apps/web/server.js` | 3000 |
| Migrate | `agentlint-migrate:packaging` | 78MB  | `agentlint` | `node dist/migrate.js`    | none |

Additional packaging evidence:

- Fail-closed: API image exits non-zero without `PERSISTENCE_HASH_SECRET` in production.
- Image inspect: non-root + no known secret filenames under `/app`.
- Compose config: PG/Redis not published.
- Unit: lifecycle, ready-drain, packaging static tests.
- No live payments or automated live provider calls.

## 9. Risks and rollback

- Forward-only migrations → backup first (`docs/BACKUP_RESTORE.md`).
- App rollback via previous deploy (`docs/ROLLBACK.md`).
- Incident freeze via DB operational controls without redeploy.
- Redis loss recoverable via orphan job recovery.
- R-033 residual: single API replica MVP until capacity-tested split.
- R-034 mitigated in packaging; R-035 still requires smoke of CORS/CSP/proxy.

## 10. Explicit non-actions

- No deployment performed
- No git push / remote configured
- No live payment
- No wallet signature
- No live DeepSeek call
- Phase 9 **not** marked complete or ACCEPTED
- No release tag

## 11. Git

- Planning commit: `docs: define phase 9 production launch plan` (`c341e9a…`)
- Packaging commit (this work): `build: add production service packaging`
