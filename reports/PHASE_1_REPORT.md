# Phase 1 Report: Monorepo and Core Infrastructure

## 1. Phase Status

| Field                      | Value                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| **Status**                 | **Completed** (manual Docker + readiness verification green)                             |
| **Date**                   | 2026-07-12                                                                               |
| **Local branch**           | `master`                                                                                 |
| **Local commit SHA**       | `d65073ea1019676ae67108f60be8c676d310320e`                                               |
| **Local commit subject**   | `feat: establish phase 1 monorepo infrastructure`                                        |
| **Working tree follow-up** | Local env auto-load, x402 exact pins, Redis volume alignment, report update (not pushed) |
| **PRD version**            | 1.1 (`PRD_AGENTLINT.md` only active PRD at root)                                         |
| **Next.js version**        | 16.2.10                                                                                  |
| **Node.js version**        | v22.17.1                                                                                 |
| **pnpm version**           | 11.11.0                                                                                  |

## 2. Objective

Establish real monorepo infrastructure for AgentLint: pnpm workspaces, Turborepo, Next.js 16 web app, Express API with `/health` and `/ready`, shared packages shell, Docker Compose for PostgreSQL/Redis, testing, public-copy validation, CI workflow, and an x402 compatibility spike — **without** building product audit features, DB schema, DeepSeek, or payment routes.

## 3. Starting Repository Condition

| Item                      | Condition at Phase 1 start                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Phase 0 report            | Present (`reports/PHASE_0_REPORT.md`)                                                                       |
| PRD                       | Dual-root risk already mitigated: archive under `docs/internal/archive/`; canonical `PRD_AGENTLINT.md`      |
| Partial monorepo scaffold | Present (apps/packages/turbo) but incomplete (no lockfile, no CI, no install validation, no Phase 1 report) |
| Git                       | Not initialized                                                                                             |
| pnpm                      | Available (11.11.0)                                                                                         |
| Docker                    | Initially not on PATH; later verified with Docker Desktop                                                   |
| Secrets                   | None committed                                                                                              |

## 4. Work Completed

1. Confirmed canonical PRD is only `PRD_AGENTLINT.md`; archived PRD retained under `docs/internal/archive/` with README notice.
2. Verified/completed Phase 0 audit fixes: `.nvmrc` (22), `engines` in root `package.json`, risk register R-024–R-029, `brand-assets/` with logo mark.
3. Finalized monorepo: root scripts, Turborepo, workspace packages, Next.js 16 web, Express API.
4. Implemented real API `/health` and `/ready` with live Postgres/Redis pings, Helmet, CORS, request IDs, central error handler, graceful SIGINT/SIGTERM shutdown.
5. Expanded public-copy scanner (recursive, brand-assets, expanded terms, unit tests, exit non-zero on violations).
6. Added CI workflow `.github/workflows/ci.yml` with Postgres/Redis service containers.
7. Installed and documented OKX x402 packages (`docs/internal/X402_COMPATIBILITY_SPIKE.md` + compile probe) with **exact** versions (no caret ranges).
8. Updated public README for setup/dev/test/build boundaries and Phase 1 security warning.
9. Ran validation: lint, typecheck, unit/integration/public-copy tests, build, Playwright e2e.
10. Initialized local Git only (no remote, no push).
11. **Manual host verification (2026-07-12):** Docker Desktop, `docker compose config`, Postgres/Redis healthy, `GET /health` and `GET /ready` HTTP 200 with config/postgres/redis all ok/reachable.
12. **Developer ergonomics fix:** `pnpm dev:api` auto-loads repository-root `.env` via `@agentlint/config` (`loadRootEnvFile`) so developers are not required to set `DATABASE_URL` / `REDIS_URL` manually in PowerShell each session.
13. Aligned Redis Compose config with non-persistent local decision (no RDB/AOF, no named volume).
14. Confirmed pnpm build dependency allowlist remains explicit (`onlyBuiltDependencies` + `allowBuilds`).

## 5. Files Changed

| File                                                      | Change                                                                  |
| --------------------------------------------------------- | ----------------------------------------------------------------------- |
| `PRD_AGENTLINT.md`                                        | Canonical PRD retained at root                                          |
| `docs/internal/archive/AgentLint_PRD_Claude_Code_v1.1.md` | Archived dual-root PRD                                                  |
| `docs/internal/archive/README.md`                         | Archive notice                                                          |
| `docs/RISK_REGISTER.md`                                   | R-024–R-029 present                                                     |
| `docs/internal/X402_COMPATIBILITY_SPIKE.md`               | Added spike findings                                                    |
| `docs/internal/DESIGN_DIRECTION.md`                       | Unchanged (reviewed)                                                    |
| `docs/ADR-001-monorepo.md`                                | Unchanged (reviewed)                                                    |
| `docs/ADR-002-api-service.md`                             | Unchanged (reviewed)                                                    |
| `docs/ADR-003-no-custom-contract.md`                      | Unchanged (reviewed)                                                    |
| `.nvmrc`                                                  | Node 22 pin                                                             |
| `.gitattributes`                                          | LF normalization                                                        |
| `.gitignore`                                              | Secrets/build ignores (`.env` ignored; `!.env.example`)                 |
| `.env.example`                                            | Env template + `CORS_ORIGINS` (no secrets)                              |
| `package.json`                                            | Root scripts, engines, packageManager                                   |
| `pnpm-workspace.yaml`                                     | Workspaces + explicit build allowlist                                   |
| `pnpm-lock.yaml`                                          | Lockfile generated; x402 exact specifiers                               |
| `turbo.json`                                              | Task graph                                                              |
| `tsconfig.base.json`                                      | Strict base TS                                                          |
| `prettier.config.cjs`                                     | Prettier config                                                         |
| `docker-compose.yml`                                      | Postgres + Redis localhost bind; Redis ephemeral                        |
| `.github/workflows/ci.yml`                                | CI pipeline                                                             |
| `README.md`                                               | Public product + setup docs; root `.env` auto-load notes                |
| `brand-assets/*`                                          | Logo mark + README                                                      |
| `apps/web/**`                                             | Next.js 16 App Router foundation UI + health route                      |
| `apps/api/**`                                             | Express API service + tests + x402 spike; `server.ts` loads root `.env` |
| `apps/api/package.json`                                   | x402 packages pinned to exact versions                                  |
| `packages/config/**`                                      | Zod env validation + `loadRootEnvFile` / parse tests                    |
| `packages/shared/**`                                      | Error envelope, request ID, constants                                   |
| `packages/ui/**`                                          | Tokens + BrandMark shell                                                |
| `packages/audit-engine/**`                                | Package shell only                                                      |
| `scripts/public-copy/check.mjs`                           | Recursive scanner export + CLI                                          |
| `scripts/public-copy/check.test.mjs`                      | Scanner unit tests                                                      |
| `scripts/public-copy/forbidden-terms.json`                | Expanded dictionary                                                     |
| `scripts/public-copy/STRATEGY.md`                         | Updated surfaces                                                        |
| `tests/README.md`                                         | Test layout notes                                                       |
| `reports/PHASE_1_REPORT.md`                               | This report                                                             |

## 6. Monorepo Architecture

### Workspace

- **pnpm workspaces** (`apps/*`, `packages/*`)
- **Turborepo** orchestrates `build`, `lint`, `typecheck`, `test`, `test:unit`, `test:integration`, `dev`
- Root scripts are real commands (no echo stubs)

### Web app (`apps/web`)

- Next.js **16.2.10** App Router, TypeScript strict, Tailwind CSS v4
- Minimal professional homepage (AgentLint product identity; no competition language)
- `GET /api/health` → `{ status: "ok", service: "agentlint-web" }`

### API app (`apps/api`)

- Express 5 + TypeScript
- Zod (via `@agentlint/config`), Pino, Helmet, configurable CORS, request ID middleware, central error handler
- Graceful shutdown for HTTP + Postgres pool + Redis client
- **Local env loading:** `server.ts` calls `loadRootEnvFile()` before `loadApiEnv()` so root `.env` is applied when present

### Shared packages

| Package                   | Role                                                          |
| ------------------------- | ------------------------------------------------------------- |
| `@agentlint/config`       | Env schemas / loaders / root `.env` file loader (server-side) |
| `@agentlint/shared`       | Error envelope, request IDs, constants                        |
| `@agentlint/ui`           | Design tokens + foundation UI                                 |
| `@agentlint/audit-engine` | Shell only (`implemented: false`)                             |

### Dependency direction

```text
apps/web → packages/ui
apps/api → packages/config, packages/shared, packages/audit-engine (shell)
packages do not depend on apps
```

## 7. Runtime and Dependency Versions

| Dependency              | Version                        |
| ----------------------- | ------------------------------ |
| Node                    | 22.17.1                        |
| pnpm                    | 11.11.0                        |
| Next.js                 | 16.2.10                        |
| React                   | 19.2.7                         |
| Express                 | 5.2.1                          |
| TypeScript              | 5.9.3                          |
| Turborepo               | 2.10.4                         |
| Vitest                  | 3.2.7                          |
| Playwright              | 1.61.1                         |
| PostgreSQL image        | `postgres:16-alpine` (compose) |
| Redis image             | `redis:7-alpine` (compose)     |
| `@okxweb3/x402-express` | **0.1.1** (exact, no `^`)      |
| `@okxweb3/x402-core`    | **0.1.0** (exact, no `^`)      |
| `@okxweb3/x402-evm`     | **0.2.1** (exact, no `^`)      |

### pnpm build dependency allowlist

`pnpm-workspace.yaml` uses an **explicit** allowlist only:

```yaml
onlyBuiltDependencies:
  - esbuild
  - sharp
  - unrs-resolver

allowBuilds:
  esbuild: true
  sharp: true
  unrs-resolver: true
```

No blanket `approve-builds --all` policy is retained in-repo.

## 8. API Endpoints

### `GET /health`

| Field                   | Value                                                                          |
| ----------------------- | ------------------------------------------------------------------------------ |
| Status code             | `200`                                                                          |
| Behavior                | Process health only (no DB/Redis)                                              |
| Response                | `{ status: "ok", service: "agentlint-api", version: "0.1.0", timestamp: ISO }` |
| Headers                 | `x-request-id` set                                                             |
| **Manual verification** | **HTTP 200** (Docker Desktop stack healthy)                                    |

### `GET /ready`

| Field                   | Value                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| Status code             | `200` when ready; `503` when not                                                          |
| Checks                  | Config (`DATABASE_URL`, `REDIS_URL`, `PORT`), real Postgres `select 1`, real Redis `PING` |
| Not hard-coded          | Yes — earlier verified with Docker unavailable → `not_ready` + dependency errors          |
| Secrets                 | Connection strings/passwords not returned                                                 |
| **Manual verification** | **HTTP 200** with config, PostgreSQL, and Redis all **ok/reachable**                      |

**Earlier sample (no Docker):** HTTP 503 with `postgres.ok=false` (`ECONNREFUSED 127.0.0.1:5432`) and `redis.ok=false` (connection retry limit).

**Manual sample (with Docker Desktop, 2026-07-12):** HTTP 200 ready path; config/postgres/redis checks ok.

## 9. Docker Infrastructure

| Item              | Detail                                                                   |
| ----------------- | ------------------------------------------------------------------------ |
| PostgreSQL        | `postgres:16-alpine`, user/db `agentlint` (local dev only)               |
| Redis             | `redis:7-alpine`, **no RDB/AOF** (`--save "" --appendonly no`)           |
| Port binding      | `127.0.0.1:5432` and `127.0.0.1:6379` only                               |
| Health checks     | `pg_isready`, `redis-cli ping`                                           |
| Named volumes     | **`agentlint_pg_data` only** (Postgres persistence for local dev)        |
| Redis volume      | **None** — consistent with ephemeral/non-persistent local Redis decision |
| Security decision | Localhost bind reduces accidental LAN exposure                           |

### Manual Docker verification (2026-07-12)

| Check                       | Result      |
| --------------------------- | ----------- |
| Docker Desktop usable       | **Pass**    |
| `docker compose config`     | **Pass**    |
| PostgreSQL container health | **healthy** |
| Redis container health      | **healthy** |

CI continues to use service containers for integration readiness on GitHub Actions.

## 10. Public Product Identity Review

| Check                                   | Result                                                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:public-copy`                 | **PASS** (9 public files scanned)                                                                                                                                            |
| Scanner unit tests                      | **6 passed**                                                                                                                                                                 |
| Forbidden terms                         | Expanded dictionary including hackathon, hack-a-thon, competition entry/project, built for genesis, prize pool, prize-winning project, judges, demo/project for judges, etc. |
| Scanned roots                           | `apps/web/app`, `apps/web/components`, `apps/web/public`, `docs/public`, `README.md`, `brand-assets`                                                                         |
| Excluded                                | `docs/internal`, `reports`, `submission-checklist`, `launch-notes/internal`, `node_modules`, `.next`, `dist`, `coverage`, `.git`, `design-references`, `scripts/public-copy` |
| False positives                         | Bare generic “prize” removed from dictionary to reduce noise; competition-context phrases retained                                                                           |
| Competition language on public surfaces | **Absent**                                                                                                                                                                   |

## 11. X402 Compatibility Spike

| Item                  | Result                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Packages inspected    | `@okxweb3/x402-express`, `@okxweb3/x402-core`, `@okxweb3/x402-evm`                                                                                                                   |
| Versions (exact pins) | `0.1.1` / `0.1.0` / `0.2.1` — **no caret ranges** in `apps/api/package.json` or lockfile specifiers                                                                                  |
| Verified exports      | `paymentMiddleware`, `x402ResourceServer`, `ExpressAdapter`, `OKXFacilitatorClient`, `x402Version`, `ExactEvmScheme`, `registerExactEvmScheme` (subpath), others listed in spike doc |
| Compile probe         | `apps/api/src/x402-spike.compile.ts`                                                                                                                                                 |
| Compile/typecheck     | Pass as part of API typecheck/build                                                                                                                                                  |
| Payment routes        | **Not implemented**                                                                                                                                                                  |
| Unknowns              | 402 header shapes, replay headers, POST route keys, settlement persistence fields, production credentials                                                                            |
| Phase 7 risk          | No install blocker; integration unknowns remain                                                                                                                                      |

Full write-up: `docs/internal/X402_COMPATIBILITY_SPIKE.md` (internal only).

## 12. Environment Variable Changes

| Variable               | Required           | Description                             |
| ---------------------- | ------------------ | --------------------------------------- |
| `DATABASE_URL`         | Yes (API)          | PostgreSQL URL for readiness            |
| `REDIS_URL`            | Yes (API)          | Redis URL for readiness                 |
| `PORT`                 | No (default 4000)  | API listen port                         |
| `LOG_LEVEL`            | No                 | Pino level                              |
| `CORS_ORIGINS`         | No                 | Comma-separated origins                 |
| `WEB_BASE_URL`         | No                 | Web public base URL                     |
| `API_BASE_URL`         | No                 | API public base URL                     |
| `NODE_ENV` / `APP_ENV` | No                 | Runtime mode                            |
| `X402_ENABLED`         | No (default false) | Payment gate (unused in Phase 1 routes) |
| `NEXT_PUBLIC_*`        | No                 | Public web defaults only                |

### Local vs production loading policy

| Rule                         | Behavior                                                              |
| ---------------------------- | --------------------------------------------------------------------- |
| Template                     | `.env.example` only (committed)                                       |
| Local secrets file           | `.env` at **repository root** (gitignored; never commit)              |
| `pnpm dev:api` / API `start` | Calls `loadRootEnvFile()` then `loadApiEnv()`                         |
| Override policy              | Existing process/hosting env vars **win** over `.env` values          |
| Production                   | Inject env via hosting platform; missing root `.env` is a no-op       |
| Hard-coded secrets           | **None** — loader only reads filesystem keys; no credential constants |

## 13. Security Review

| Area              | Assessment                                                                           |
| ----------------- | ------------------------------------------------------------------------------------ |
| Secrets           | `.env` gitignored; no production secrets committed; no hard-coded secrets in loaders |
| Docker exposure   | Compose binds DB/Redis to localhost only; verified with Docker Desktop               |
| CORS              | Configurable origin list                                                             |
| Helmet            | Enabled on API                                                                       |
| Request IDs       | Middleware + error envelope                                                          |
| Logging           | Pino with redaction paths for auth/cookies/URLs/secrets                              |
| SSRF impact       | No outbound audit scanner yet (Phase 3+)                                             |
| Database exposure | Localhost-only; named volume for local Postgres only; no business schema yet         |
| Redis exposure    | Localhost-only; ephemeral (no persistence volume)                                    |
| Supply-chain      | Lockfile present; CI uses `--frozen-lockfile`; x402 exact pins; R-026 recorded       |
| x402              | Packages installed only; no payment execution                                        |

## 14. Risk Register Changes

Added/confirmed:

- **R-024** OpenAPI external reference SSRF (no free external `$ref` fetch)
- **R-025** Persistent XSS through report evidence
- **R-026** npm supply-chain compromise
- **R-027** TLS downgrade or invalid certificate handling
- **R-028** Sensitive target data sent to DeepSeek
- **R-029** ReDoS in secret/leakage detection regex

## 15. Tests Added

### Unit

- Config validation (`packages/config` `env.test.ts`)
- **Root `.env` loader** (`packages/config` `load-env-file.test.ts` — 7 tests): parse, monorepo root discovery, apply without override, missing-file no-op, `loadApiEnv` after file load)
- Shared error envelope (`packages/shared`)
- Audit-engine import/shell (`packages/audit-engine`)
- API `HttpError` unit test
- Web health route unit test
- Public-copy scanner unit tests (Node test runner)

### Integration

- API `/health` via Supertest
- API `/ready` reflects real dependency connectivity (or failure) without leaking credentials
- Error handler structured envelope via Supertest

### E2E

- Playwright homepage smoke: AgentLint visible, no forbidden copy, desktop no overflow, mobile no overflow — **2 passed** (earlier Phase 1 run)

### Public-copy

- CLI scanner + unit suite

### Configuration

- CI workflow validates install/lint/typecheck/test/public-copy/build with Postgres/Redis services

## 16. Commands Executed

```text
pnpm --version
node -v
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm test:unit
pnpm test:integration
pnpm test:public-copy
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
pnpm --filter @agentlint/api exec tsx src/server.ts
# HTTP checks via Invoke-RestMethod / Invoke-WebRequest for /health and /ready
docker compose config   # Pass (manual re-verification 2026-07-12)
docker compose up -d    # Pass with Docker Desktop (manual)
docker compose ps       # postgres healthy, redis healthy (manual)
git init
git status / commits (local only; no push)
```

## 17. Exact Command Results

### Automated suite (re-run after env-load + pins + Redis volume fix)

| Command                 | Exit Code | Result                                                                                                 |
| ----------------------- | --------: | ------------------------------------------------------------------------------------------------------ |
| `pnpm lint`             |         0 | All packages pass                                                                                      |
| `pnpm typecheck`        |         0 | All packages pass                                                                                      |
| `pnpm test`             |         0 | Workspace tests + 6 public-copy unit tests pass; config suite **11** tests (includes 7 env-file tests) |
| `pnpm test:public-copy` |         0 | 9 files scanned, PASS                                                                                  |
| `pnpm build`            |         0 | API tsc + Next.js 16.2.10 production build OK                                                          |

### Manual runtime verification (2026-07-12)

| Check                   | Result                                                       |
| ----------------------- | ------------------------------------------------------------ |
| Docker Desktop          | Usable                                                       |
| `docker compose config` | Success                                                      |
| PostgreSQL health       | **healthy**                                                  |
| Redis health            | **healthy**                                                  |
| API `GET /health`       | **HTTP 200** (`status=ok`, `service=agentlint-api`)          |
| API `GET /ready`        | **HTTP 200** with config / postgres / redis **ok/reachable** |

### Historical notes (pre–Docker Desktop)

| Command                      | Exit Code | Result                                                                            |
| ---------------------------- | --------: | --------------------------------------------------------------------------------- |
| API `GET /ready` (no Docker) |       503 | Real `not_ready` with postgres/redis failures                                     |
| `pnpm test:e2e`              |         0 | 2 Playwright tests passed                                                         |
| Important warnings           |         — | Turbo “no output files” for test tasks; Next allowedDevOrigins HMR warning in e2e |

## 18. Git Status

| Item                 | Result                                            |
| -------------------- | ------------------------------------------------- |
| `git init`           | Success (was not a git repo at Phase 1 start)     |
| Local commit SHA     | **`d65073ea1019676ae67108f60be8c676d310320e`**    |
| Local commit subject | `feat: establish phase 1 monorepo infrastructure` |
| Prior local commits  | Also includes `chore: establish phase 0 baseline` |
| Remote               | **None**                                          |
| `git push`           | **Not executed**                                  |
| GitHub connect       | **Not performed**                                 |

## 19. Known Issues

1. ~~Docker not installed~~ **Resolved on host** via Docker Desktop; compose + health checks verified manually.
2. **pnpm 11 build script policy** — explicit `onlyBuiltDependencies` / `allowBuilds` allowlist required for `esbuild`, `sharp`, `unrs-resolver`.
3. **Windows vitest path filters** — `src/**/*.unit.test.ts` failed; switched to name filters (`unit.test` / `integration.test`).
4. **Next.js e2e HMR cross-origin warning** for `127.0.0.1` (non-blocking for smoke tests).
5. **No production secrets provisioned** (expected for Phase 1).
6. **Working tree may contain uncommitted follow-up fixes** after SHA `d65073ea…` (env auto-load, x402 exact pins, Redis volume alignment, this report). Do not push until review/commit as desired.

## 20. Deviations from PRD

| Topic                     | Deviation                                                                  | Rationale                                                             |
| ------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Local Docker verification | Initially blocked; later completed on host                                 | Docker Desktop now verified; compose localhost binds retained         |
| Dual PRD at root          | None remaining                                                             | Archive completed                                                     |
| Redis local persistence   | Ephemeral (no volume / no AOF) vs generic “named volumes for data” wording | Intentional for local cache simplicity; Postgres retains named volume |

No architecture stack replacements (Next 16, Express, pnpm, Postgres, Redis, Turborepo retained).

## 21. Blockers and Uncertainties

### Blockers for Phase 1 completion

- **None.** Manual Docker + `/health` + `/ready` verification is green. Automated lint/typecheck/test/public-copy/build re-run is green.

### Uncertainties for later phases

1. Full x402 middleware option shapes / headers (Phase 7).
2. DeepSeek structured-output flags for `deepseek-v4-flash` (Phase 5).
3. Hosting vendor final choice (Phase 9).

## 22. Remaining Work

- Phase 2: database schema, Drizzle, repositories, seed
- Phase 3: target safety guard (release-blocking)
- Phase 4: deterministic audit engine
- Phase 5: DeepSeek enrichment
- Phase 6: full product web UI/reports
- Phase 7: x402 payment + A2MCP

**Not started in this update:** Phase 2 or later product work.

## 23. Recommended Next Phase

**Phase 2: Database, Domain Types, and Persistence**

Recommended only after this Phase 1 report is audited. Prerequisites:

1. Phase 1 acceptance reviewed
2. Docker Desktop (or remote Postgres/Redis) available for migrate/seed validation — **now available on this host**
3. Do not start audit engine or payments yet

---

**Phase 1 product features intentionally not built:** audit engine, SSRF scanner, score engine, DeepSeek client, x402 payment routes, business DB schema, full landing page, dashboard, badges, fake working product data.
