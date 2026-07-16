# Deployment Runbook (Phase 9)

**Status:** Phase 9-D staging **preparation** complete — **not** authorization to deploy; Phase 9 **not ACCEPTED**  
**Architecture:** `docs/PRODUCTION_ARCHITECTURE.md`  
**Env:** `docs/ENV_PRODUCTION.md`, `.env.production.example`, `.env.staging.example`  
**Staging prep:** `docs/internal/PHASE_9_STAGING_PREP.md`  
**Rollback:** `docs/ROLLBACK.md`  
**Backup:** `docs/BACKUP_RESTORE.md`  
**Packaging:** `docker/Dockerfile.*`, `docker/packaging/docker-compose.yml`, `pnpm packaging:validate`  
**Staging tools:** `pnpm staging:config:check`, `pnpm staging:smoke`

No automatic deployment from this repository. Product owner configures remote, pushes, provisions hosts, enters secrets, and deploys.

---

## 1. Preconditions

- [ ] Phase 8 accepted baseline available (`dfd0894…` source + later hardening commits)
- [ ] Secrets provisioned in host secret manager (not git)
- [ ] Managed PostgreSQL + Redis private networking ready
- [ ] Domains reserved; TLS certificates available (or platform-managed)
- [ ] `pnpm` CI green on the release candidate commit
- [ ] Backup policy understood (`docs/BACKUP_RESTORE.md`)

---

## 2. Deployment order

### Staging (exact operator order — Phase 9-D)

```text
1. Provision PostgreSQL and Redis (private; TLS preferred)
2. Record backup/checkpoint (empty schema OK first time)
3. Run staging config validation:
     pnpm staging:config:check -- --env-file <staging-env-path>
4. Build/publish migrate image or prepare approved migrate command
5. Run migration EXACTLY ONCE (failure stops rollout)
6. Deploy API with ONE replica, START_WORKERS=true
7. Verify API /health, /ready, worker heartbeat
8. Deploy/rebuild web using final staging API URL (NEXT_PUBLIC_API_BASE_URL)
9. Verify web /api/health
10. Execute no-payment smoke:
      pnpm staging:smoke -- --web-url <https> --api-url <https>
11. Enable optional AI only after deterministic free path works
12. Enable testnet payment only after unpaid 402 path is verified
```

Application containers **must not** migrate automatically. Migration failure **stops** the rollout.

### Production (same topology; stricter change control)

```text
1. Provision secrets
2. PostgreSQL up + network ACL
3. Redis up + network ACL
4. Logical backup of DB (empty schema OK first time)
5. Run migrations ONCE: DATABASE_URL=… pnpm db:migrate:production
   (or one-shot migrate container from docker/Dockerfile.migrate)
6. Deploy API — MVP replica count = 1, START_WORKERS=true
7. Verify API /health and /ready
8. Deploy Web image built with NEXT_PUBLIC_API_BASE_URL = production API
9. Configure edge TLS + CORS_ORIGINS
10. Smoke tests (docs/internal/PHASE_9_SMOKE_TEST.md + staging:smoke pattern)
11. Enable optional features (AI / x402) only after smoke green
```

### Migration policy

- **Command (production):** `DATABASE_URL=… pnpm db:migrate:production`  
  (builds `@agentlint/database` then `node dist/migrate.js`)
- **Dev convenience:** `pnpm db:migrate` (tsx source) — not the production path.
- **When:** Before API traffic that requires new schema; **blocks** rollout on failure.
- **Locking:** Single migrate process only; Drizzle uses `max: 1` connection. Do not run concurrent migrate jobs.
- **Startup:** Application containers **must not** migrate on boot. Explicit release step only.
- **Backup:** Checkpoint/backup before migrate (`docs/BACKUP_RESTORE.md`).
- **Forward-only:** No automatic down migrations; plan dual-version compatibility for rolling deploys (additive schema first).
- **Never** auto-run destructive production migrations.

### Image build commands

```bash
pnpm packaging:build
# equivalent:
docker build -f docker/Dockerfile.api -t agentlint-api:packaging .
docker build -f docker/Dockerfile.web \
  --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com \
  -t agentlint-web:packaging .
docker build -f docker/Dockerfile.migrate -t agentlint-migrate:packaging .
```

Changing any `NEXT_PUBLIC_*` value requires **rebuilding** the web image.

### Startup commands (containers)

| Service | Command                   | Notes                                     |
| ------- | ------------------------- | ----------------------------------------- |
| migrate | `node dist/migrate.js`    | One-shot; exit when done                  |
| API     | `node dist/server.js`     | `START_WORKERS=true` (default); port 4000 |
| Web     | `node apps/web/server.js` | port 3000; standalone                     |

### Worker topology (MVP)

- Workers co-located with API (`START_WORKERS=true`).
- **API replica count = 1** — do not horizontal-autoscale API for MVP.
- Future: dedicated worker process + `START_WORKERS=false` on API replicas (not packaged yet).
- See `docs/PRODUCTION_ARCHITECTURE.md` and risk R-033.

### Startup order detail

| Step | Service  | Ready when                              |
| ---- | -------- | --------------------------------------- |
| A    | Postgres | accepts connections; migrations applied |
| B    | Redis    | `PING` ok                               |
| C    | API      | `/health` 200; `/ready` status ready    |
| D    | Web      | `/api/health` 200; can fetch API CORS   |

---

## 3. Domain and TLS

| Host (production placeholders) | Points to    |
| ------------------------------ | ------------ |
| `app.example.com`              | Web platform |
| `api.example.com`              | API platform |

| Host (staging placeholders)     | Points to    |
| ------------------------------- | ------------ |
| `staging.agentlint.example`     | Web platform |
| `api-staging.agentlint.example` | API platform |

- HTTPS only in staging/production (config check rejects localhost and non-HTTPS).
- HSTS set by Next production headers (staging HSTS optional until domains stable).
- API behind reverse proxy: set `TRUST_PROXY=true` only if the proxy is trusted and overwrites `X-Forwarded-For`.
- Redirect HTTP → HTTPS at the edge.
- Do not expose Postgres/Redis ports publicly.
- Full DNS/CORS/CSP/proxy guide: `docs/internal/PHASE_9_STAGING_PREP.md` §6.

---

## 4. CORS and origins

```text
CORS_ORIGINS=https://app.example.com
WEB_BASE_URL=https://app.example.com
API_BASE_URL=https://api.example.com
NEXT_PUBLIC_API_BASE_URL=https://api.example.com
```

- No wildcard `*` with credentials (API uses `credentials: false`).
- Include staging origin only on staging API.

---

## 5. Health / readiness probes

| Probe         | URL                           | Expect                    |
| ------------- | ----------------------------- | ------------------------- |
| API liveness  | `GET https://api…/health`     | 200 `{ status: "ok" }`    |
| API readiness | `GET https://api…/ready`      | 200 `{ status: "ready" }` |
| Web health    | `GET https://app…/api/health` | 200                       |

| Parameter         | Recommendation      |
| ----------------- | ------------------- |
| Initial delay     | 20–40s (cold start) |
| Interval          | 10–30s              |
| Timeout           | 5s                  |
| Failure threshold | 3                   |

Readiness includes postgres/redis/config; intentional pause remains ready with `operationalMode`.  
During graceful shutdown, readiness becomes `not_ready` (`draining_or_starting`) without mutating data.  
Never include connection strings or tokens in probe responses.

### Graceful shutdown

Send `SIGTERM` to API. Process: stop claiming jobs → close HTTP → close pools → exit within `SHUTDOWN_TIMEOUT_MS` (default 10s). Duplicate signals are safe.

## 5b. Local packaging verification (not production)

```bash
cp docker/packaging/.env.example docker/packaging/.env.local
# edit placeholders only
docker compose -f docker/packaging/docker-compose.yml --env-file docker/packaging/.env.local config
pnpm packaging:validate   # builds images when Docker available; inspects non-root/no secrets
# optional full stack:
docker compose -f docker/packaging/docker-compose.yml --env-file docker/packaging/.env.local up -d --build
```

Do **not** `docker compose down -v` unless intentionally destroying the packaging Postgres volume.

---

## 6. Operator authentication

- Generate strong token offline: `openssl rand -hex 32`
- Set `OPERATOR_TOKEN` only on API/operator hosts
- Verify unauthenticated `GET /internal/v1/operations/status` → **404**
- Restrict path at reverse proxy (IP allowlist / private network)
- Never put token in web env or browser

---

## 7. AI production configuration

Verified live bounds (do not loosen without re-measurement):

| Setting             | Value    |
| ------------------- | -------- |
| Per-attempt timeout | 30000 ms |
| Total deadline      | 40000 ms |
| Max output tokens   | 1800     |
| Max retries         | 1        |

Behavior guarantees:

- Deterministic audit completes without waiting for AI
- Pending AI uses browser poll of **GET report only** (no DeepSeek from client)
- Completed enrichment reused; refresh does not re-call provider
- Failures non-fatal; no raw prompts/provider bodies in logs

**Disable without redeploy:** operator control `aiEnrichmentEnabled=false` (DB).  
**Disable at process:** `AI_ENRICHMENT_ENABLED=false` or unset key.

---

## 8. Payment / network policy

- Default `X402_ENABLED=false` for first production cut if paid path not required.
- When enabled: **testnet** (`eip155:1952`) unless separate product-owner mainnet approval.
- OKX credentials required in production when enabled (fail closed).
- Intake kill switch: `paymentIntakeEnabled` / `acceptNewPaidAudits` (DB).
- Reconciliation workers continue when intake paused.
- **No automated live payment** in deploy pipeline.

---

## 9. Logging and monitoring

- Structured pino logs with redaction paths (`apps/api/src/logger.ts`)
- Request IDs via middleware
- Heartbeats: Redis keys `agentlint:worker:heartbeat:*`
- Protected metrics/economics via operator API
- Alert evaluator: queue depth, failure rates, stale heartbeats, settlement anomalies — **safe codes only**

Never log: API keys, operator tokens, private keys, raw prompts, raw provider responses, raw target bodies.

---

## 10. Retention scheduling

- Prefer scheduled **dry-run** review weekly
- Apply only with `confirm: APPLY_RETENTION` after backup
- Never schedule unattended apply on production without documented approval

---

## 11. Smoke tests after deploy

Follow `docs/internal/PHASE_9_SMOKE_TEST.md` (no payment).  
Record results in smoke-test log for `reports/PHASE_9_REPORT.md`.

---

## 12. Rollback

See `docs/ROLLBACK.md`. Triggers include: readiness fail, SSRF regression, secret leak, payment double-settle suspicion, public-copy failure, critical dependency CVE without mitigation.
