# Production Architecture (Phase 9)

**Status:** Planning — not deployed  
**Baseline source:** Phase 8 accepted `dfd0894334282e2f21109ee77000c87f270144a8`  
**Related:** `docs/internal/PHASE_9_PLAN.md`, `docs/DEPLOYMENT.md`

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
| **Web**          | `apps/web` (`next start`)                            | Marketing, audit UX, report UI, wallet **client** for testnet x402                                            |
| **API**          | `apps/api` (`node dist/server.js`)                   | Public HTTP API, readiness, rate limits, ops routes, **audit job worker**, **payment workers** (when x402 on) |
| **PostgreSQL**   | Managed PG 16                                        | Audits, reports, payments, controls, denylist, operator events, AI metadata                                   |
| **Redis**        | Managed Redis 7                                      | Job queue, rate-limit counters, concurrency leases, worker heartbeats, alert dedupe                           |
| **Operator CLI** | `pnpm ops:metrics` / `ops:economics` / `ops:fixture` | Authenticated operator diagnostics (server-side token)                                                        |
| **Retention**    | Operator `POST .../retention/*` or scheduled job     | Dry-run first; confirm apply; never automatic hard-delete without policy                                      |

### Why not one process for web + API

- Next.js and Express have different lifecycle, memory, and scaling profiles.
- Web must never receive operator tokens, DeepSeek keys, OKX secrets, or DB URLs.
- Workers claim Redis leases and open outbound target HTTP; they must not share a browser-facing Next runtime.

### MVP workers co-location (accepted for Phase 9)

Current production entry `apps/api/src/server.ts` starts:

- HTTP server
- `AuditJobQueue` worker (`startWorker: true`)
- `PaymentWorker` when `X402_ENABLED=true`
- Alert evaluator loop when worker starts

**Rationale:** Minimal services for first launch; leases + orphan recovery already multi-instance safe.

**Scale-out path (later, not required for planning):**

1. Run N API replicas (each with workers) — Redis leases prevent double-processing.
2. Or split: API-only (`startWorker: false`) + dedicated worker process (same image, different command).
3. Never run workers inside the Next.js web process.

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

| Endpoint                               | Service | Use                                                                                              |
| -------------------------------------- | ------- | ------------------------------------------------------------------------------------------------ |
| `GET /api/health` or web `/api/health` | Web     | Liveness of Next process                                                                         |
| `GET /health`                          | API     | Process up (`status: ok`)                                                                        |
| `GET /ready`                           | API     | Postgres + Redis + config + controls loadable; payment workers flag; **does not** expose secrets |

**Probe policy:**

- **Liveness:** `/health` — restart if repeatedly failing.
- **Readiness:** `/ready` — remove from load balancer if not ready; intentional intake pause still returns ready with `operationalMode`.
- Web readiness: HTTP 200 on `/` or `/api/health` after cold start.

---

## 5. Scaling model

| Layer         | Scale unit                 | Notes                                                                                  |
| ------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| Web           | Horizontal (stateless)     | No sticky sessions required for MVP                                                    |
| API + workers | Horizontal with care       | Shared Postgres + Redis; controls DB-authoritative; concurrency leases global/per-host |
| Postgres      | Vertical + managed backups | Connection pool per replica (`DATABASE_POOL_MAX`)                                      |
| Redis         | Single primary (MVP)       | Queue + limits; loss recoverable via DB orphan re-enqueue                              |

**Outbound audit concurrency:** `AUDIT_GLOBAL_CONCURRENCY` / `AUDIT_PER_HOST_CONCURRENCY` (Redis ZSET leases).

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
5. `pnpm db:migrate` (forward-only)
6. API deploy + workers start
7. Web deploy with `NEXT_PUBLIC_API_BASE_URL` pointing at production API
8. Edge TLS + CORS allowlist
9. Smoke tests (`docs/internal/PHASE_9_SMOKE_TEST.md`)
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
