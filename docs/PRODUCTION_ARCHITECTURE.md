# Production Architecture (Phase 9)

**Status:** Phase 9-B packaging in progress — not deployed, not ACCEPTED  
**Baseline source:** Phase 8 accepted `dfd0894334282e2f21109ee77000c87f270144a8`  
**Related:** `docs/internal/PHASE_9_PLAN.md`, `docs/DEPLOYMENT.md`, `docker/`

Public product surfaces must never mention hackathon, competition, submission, judges, prizes, or awards.

---

## 1. Goals

- Preserve Phase 3–8 security gates (SSRF, rate limits, operator 404 anti-enum, payment isolation, AI non-scoring).
- Prefer the **simplest** architecture that keeps web, API, workers, Postgres, and Redis correctly separated at the **trust boundary**.
- Fail closed on missing secrets and misconfiguration.
- Support controlled launch without assuming a single process can host Next.js + Express + workers safely as one Node process.

---

## 2. Service boundaries

```text
                    Internet
                       │
          ┌────────────┴────────────┐
          │   Edge / TLS terminate  │  (CDN or reverse proxy)
          └────────────┬────────────┘
               ┌───────┴────────┐
               │                │
        ┌──────▼──────┐  ┌──────▼──────┐
        │  Web (Next) │  │  API (Expr) │
        │  :443       │  │  :443→4000  │
        └──────┬──────┘  └──────┬──────┘
               │ CORS            │
               │ NEXT_PUBLIC_    │  private only:
               │ API_BASE_URL    │  · Postgres
               │                 │  · Redis
               │                 │  · /internal/* (ACL)
               │                 │  · workers (in-process MVP)
               └─────────────────┘
```

| Component        | Package / entry                                      | Responsibility                                                                                                |
| ---------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Web**          | `apps/web` (`node apps/web/server.js` standalone)    | Marketing, audit UX, report UI, wallet **client** for testnet x402                                            |
| **API**          | `apps/api` (`node dist/server.js`)                   | Public HTTP API, readiness, rate limits, ops routes, **audit job worker**, **payment workers** (when x402 on) |
| **Migrate**      | `packages/database` (`node dist/migrate.js`)         | One-shot forward-only schema apply — **never** inside API/web startup                                         |
| **PostgreSQL**   | Managed PG 16                                        | Audits, reports, payments, controls, denylist, operator events, AI metadata                                   |
| **Redis**        | Managed Redis 7                                      | Job queue, rate-limit counters, concurrency leases, worker heartbeats, alert dedupe                           |
| **Operator CLI** | `pnpm ops:metrics` / `ops:economics` / `ops:fixture` | Authenticated operator diagnostics (server-side token)                                                        |
| **Retention**    | Operator `POST .../retention/*` (not auto-scheduler) | Dry-run first; confirm apply; never automatic hard-delete without policy                                      |

### Exact production entrypoints

| Role                                 | File path                                              | Package script                       | Process lifecycle                                    |
| ------------------------------------ | ------------------------------------------------------ | ------------------------------------ | ---------------------------------------------------- |
| Next.js web                          | `apps/web` → standalone server                         | image `CMD node apps/web/server.js`  | HTTP only; no workers                                |
| Express API                          | `apps/api/src/server.ts` → `dist/server.js`            | `pnpm --filter @agentlint/api start` | HTTP + optional co-located workers                   |
| Audit queue + orphan recovery        | started from `createApp` when `START_WORKERS=true`     | (in API process)                     | Redis claim/lease; stop on SIGTERM                   |
| Payment reconcile + settled recovery | `PaymentWorker` when x402 + workers                    | (in API process)                     | Fenced recovery; stop on SIGTERM                     |
| Alert evaluator                      | interval in `createApp` when workers on                | (in API process)                     | Best-effort; multi-replica may evaluate (idempotent) |
| Retention                            | operator HTTP only                                     | `POST /internal/.../retention/*`     | **Not** runtime-scheduled in MVP                     |
| Migrations                           | `packages/database/src/migrate.ts` → `dist/migrate.js` | `pnpm db:migrate:production`         | One-shot; exit 0/1; never long-running               |

### Why not one process for web + API

- Next.js and Express have different lifecycle, memory, and scaling profiles.
- Web must never receive operator tokens, DeepSeek keys, OKX secrets, or DB URLs.
- Workers claim Redis leases and open outbound target HTTP; they must not share a browser-facing Next runtime.

### Worker topology decision (Phase 9-B) — Option B

**Decision:** Keep workers **co-located** with the API process. **Do not** introduce a dedicated worker image yet.

| Policy                | MVP production rule                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| **API replica count** | **1** (enforce in host/orchestrator; do not horizontal-autoscale API until capacity-tested)                   |
| `START_WORKERS`       | default **`true`** on the single API replica                                                                  |
| Future split          | Same API image with `START_WORKERS=false` on HTTP-only replicas + dedicated worker process (not packaged yet) |
| Web                   | Never starts workers                                                                                          |

**Justification (simplest safe option):**

- Avoids a second long-running service and split-brain config for MVP.
- Redis job leases, orphan recovery, payment fencing, and concurrency leases already bound duplicate _claim_ work.
- Alert evaluation on multiple processes is idempotent/noisy but not payment-critical; MVP still keeps **one** API replica to bound CPU, outbound concurrency, and restart blast radius (R-033).
- Migrations remain a **separate** one-shot job (`docker/Dockerfile.migrate` / `pnpm db:migrate:production`).

**Jobs and safety:**

| Job                                  | Lock/lease               | Singleton required?      | Safe on every API replica?             |
| ------------------------------------ | ------------------------ | ------------------------ | -------------------------------------- |
| Audit queue claim                    | Redis list + lease token | No (lease-safe)          | Lease-safe; still prefer 1 replica MVP |
| Orphan recovery                      | Redis atomic claim       | No (claim-safe)          | Lease-safe                             |
| Payment reconcile / settled recovery | DB + payment fencing     | No (idempotent settle)   | Prefer 1 until capacity-tested         |
| Alert evaluator                      | Dedupe keys              | Prefer 1                 | OK but redundant work                  |
| Retention apply                      | Explicit operator lock   | Yes (operator-triggered) | N/A (not auto)                         |
| Migrations                           | Single migrate job       | **Yes**                  | **Never** on app start                 |

**Background workers start inside the API process** when `START_WORKERS=true` (default).

---

## 3. Network boundaries

| Surface                     | Exposure     | Notes                                                                       |
| --------------------------- | ------------ | --------------------------------------------------------------------------- |
| Web origin                  | Public HTTPS | CDN optional                                                                |
| API origin                  | Public HTTPS | Only public routes intended for clients                                     |
| `/internal/v1/operations/*` | **Private**  | Bearer operator token + network ACL (VPN/IP allowlist); 404 if unconfigured |
| Postgres                    | Private      | No public port; TLS to managed provider preferred                           |
| Redis                       | Private      | AUTH/TLS; no public port                                                    |
| Operator CLI host           | Private      | Holds `OPERATOR_TOKEN` in shell env only                                    |

**Required ports (logical):**

| Service  | Port                        | Protocol |
| -------- | --------------------------- | -------- |
| Web      | 443 (edge) → container 3000 | HTTPS    |
| API      | 443 (edge) → container 4000 | HTTPS    |
| Postgres | 5432 (private)              | TCP TLS  |
| Redis    | 6379 (private)              | TCP TLS  |

---

## 4. Health and readiness

| Endpoint          | Service | Use                                                                                          |
| ----------------- | ------- | -------------------------------------------------------------------------------------------- |
| `GET /api/health` | Web     | Liveness of Next process (no secrets)                                                        |
| `GET /health`     | API     | Process up (`status: ok`) — liveness                                                         |
| `GET /ready`      | API     | Postgres + Redis + config + controls; **false during drain**; **does not** expose secrets    |
| Worker heartbeat  | API ops | Stale heartbeats visible via protected `/internal/.../status` when operator token configured |

**Recommended probe parameters (platform-agnostic):**

| Probe                        | Initial delay | Interval | Timeout | Failure threshold |
| ---------------------------- | ------------- | -------- | ------- | ----------------- |
| Web liveness (`/api/health`) | 20–30s        | 10–30s   | 5s      | 3                 |
| API liveness (`/health`)     | 15–25s        | 10–30s   | 5s      | 3                 |
| API readiness (`/ready`)     | 20–40s        | 10s      | 5s      | 3                 |

**Probe policy:**

- **Liveness:** `/health` — restart if repeatedly failing.
- **Readiness:** `/ready` — remove from load balancer if not ready; intentional intake pause still returns ready with `operationalMode`.
- **Shutdown:** readiness becomes `not_ready` / `draining_or_starting` immediately; readiness checks must not mutate data.
- Web readiness: HTTP 200 on `/api/health` after cold start.

### Graceful shutdown (API)

On `SIGTERM` / `SIGINT` (idempotent; single drain):

1. Mark process draining → `/ready` returns 503
2. Stop background timers (alerts/heartbeats)
3. Stop payment worker and audit job queue (no new claims)
4. Close HTTP server (in-flight requests finish within bound)
5. Close PostgreSQL pool and Redis clients
6. Exit 0; if `SHUTDOWN_TIMEOUT_MS` (default 10s) exceeded → exit 1

Unhandled rejections are logged; uncaught exceptions initiate the same drain. Fatal missing production config exits **before** listen (`process.exit(1)`).

---

## 5. Scaling model

| Layer         | Scale unit                 | Notes                                                                               |
| ------------- | -------------------------- | ----------------------------------------------------------------------------------- |
| Web           | Horizontal (stateless)     | No sticky sessions required for MVP                                                 |
| API + workers | **MVP: 1 replica**         | Co-located workers; do not autoscale API horizontally until capacity-tested (R-033) |
| Postgres      | Vertical + managed backups | Connection pool per replica (`DATABASE_POOL_MAX`)                                   |
| Redis         | Single primary (MVP)       | Queue + limits; loss recoverable via DB orphan re-enqueue                           |

**Outbound audit concurrency:** `AUDIT_GLOBAL_CONCURRENCY` / `AUDIT_PER_HOST_CONCURRENCY` (Redis ZSET leases).

**Do not assume scaling the API is safe** for MVP even though leases reduce double-claim risk.

---

## 6. Persistent storage

| Store          | Persistence              | Data                                                                             |
| -------------- | ------------------------ | -------------------------------------------------------------------------------- |
| PostgreSQL     | **Durable** (required)   | All business truth                                                               |
| Redis          | **Ephemeral OK** for MVP | Queue/leases/limits/heartbeats; jobs recoverable from pending audits after grace |
| Object storage | Not required MVP         | Reports live in Postgres `report_json`                                           |

Local `docker-compose.yml` runs Redis with no RDB/AOF — production may enable AOF for smoother restarts but **must not** treat Redis as sole durable store for payments or reports.

---

## 7. Deployment dependencies (order)

1. Secrets provisioned in host secret store
2. PostgreSQL provisioned + network ACL
3. Redis provisioned + network ACL
4. **Backup snapshot** of empty/schema DB if re-migrating
5. **One-shot** `pnpm db:migrate:production` (or migrate image) — **not** on every API replica
6. API deploy (1 replica, `START_WORKERS=true`) + workers start
7. Web deploy with `NEXT_PUBLIC_API_BASE_URL` pointing at production API (**rebuild web image** if this public URL changes)
8. Edge TLS + CORS allowlist
9. Smoke tests (`docs/internal/PHASE_9_SMOKE_TEST.md`)

## 8. Production packaging (Phase 9-B)

| Image              | Dockerfile                  | Tag (local packaging)         | Runtime user            | Port | Command                   |
| ------------------ | --------------------------- | ----------------------------- | ----------------------- | ---- | ------------------------- |
| API (+ workers)    | `docker/Dockerfile.api`     | `agentlint-api:packaging`     | `agentlint` (uid 10001) | 4000 | `node dist/server.js`     |
| Web                | `docker/Dockerfile.web`     | `agentlint-web:packaging`     | `agentlint` (uid 10001) | 3000 | `node apps/web/server.js` |
| Migrate (one-shot) | `docker/Dockerfile.migrate` | `agentlint-migrate:packaging` | `agentlint` (uid 10001) | none | `node dist/migrate.js`    |

**Build commands:**

```bash
pnpm packaging:build
# or:
docker build -f docker/Dockerfile.api -t agentlint-api:packaging .
docker build -f docker/Dockerfile.web -t agentlint-web:packaging \
  --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com .
docker build -f docker/Dockerfile.migrate -t agentlint-migrate:packaging .
```

**Local production-like verification (not production deploy):**

```bash
cp docker/packaging/.env.example docker/packaging/.env.local
docker compose -f docker/packaging/docker-compose.yml --env-file docker/packaging/.env.local up -d --build
pnpm packaging:validate
```

- Does **not** replace root `docker-compose.yml` (dev).
- Never `docker compose down -v` without explicit operator intent (destroys named volume).
- Postgres volume: `packaging_pg_data`. Redis: ephemeral (no AOF/RDB) — matches product expectation.
- No real secrets; placeholder `PERSISTENCE_HASH_SECRET` only.
- **No dedicated worker image** in MVP; workers co-located with API.

**Security properties (all app images):**

- Multi-stage; frozen lockfile; non-root; no `.env` / git history / secrets copied
- API: compiled JS only (no tsx); migrations not auto-run
- Web: standalone; `NEXT_PUBLIC_*` build-time only; client source maps not shipped as product policy
- No privileged mode; no Docker socket; PG/Redis not published in packaging compose
- Internal operator routes remain non-browser-discoverable (404 without strong token)

**Migration packaging policy:**

- Command: `DATABASE_URL=… pnpm db:migrate:production` (builds package then `node dist/migrate.js`)
- Run **once** before app rollout; failure **blocks** deploy
- Forward-only Drizzle migrations; backup/checkpoint first (`docs/BACKUP_RESTORE.md`)
- Rolling deploy: apply additive migrations before dual-version traffic; no automatic down migrations
- App containers **must not** re-run migrate on every start

10. Operator token configured only after private path verified

---

## 8. Recommended host pattern (PRD-aligned defaults)

PRD / implementation plan defaults (not mandatory vendors):

| Layer         | Typical choice                        | Alternative                          |
| ------------- | ------------------------------------- | ------------------------------------ |
| Web           | Vercel (Next 16)                      | Cloudflare Pages / container         |
| API + workers | Railway / Render / Fly.io container   | Single VPS with reverse proxy        |
| Postgres      | Neon / RDS / managed PG               | Same provider as API private network |
| Redis         | Upstash / Elasticache / managed Redis | Same VPC as API                      |

**Constraint:** Web and API **different origins** with explicit CORS; do not proxy operator routes through the public web origin.

---

## 9. Identity and public copy

- Production copy must pass `pnpm test:public-copy`.
- No competition/hackathon/judges/prizes language on public surfaces.
- Internal docs (`docs/internal/*`, `reports/*`) stay off public hosting.

---

## 10. Open packaging work (implementation, not planning-complete)

| Gap                               | Plan                                                                  |
| --------------------------------- | --------------------------------------------------------------------- |
| No production Dockerfile yet      | Add multi-stage `Dockerfile.api` / web build in P9-B                  |
| No `vercel.json` / host manifests | Add when vendor chosen                                                |
| Workers not a separate entrypoint | Document co-location; optional `WORKER_ONLY` later                    |
| CSP connect-src                   | Production builds from `NEXT_PUBLIC_API_BASE_URL` (hardening started) |
