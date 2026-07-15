# Deployment Runbook (Phase 9)

**Status:** Planning — do not treat as authorization to deploy without product-owner go-ahead  
**Architecture:** `docs/PRODUCTION_ARCHITECTURE.md`  
**Env:** `docs/ENV_PRODUCTION.md`, `.env.production.example`  
**Rollback:** `docs/ROLLBACK.md`  
**Backup:** `docs/BACKUP_RESTORE.md`

No automatic deployment from this repository. No `git push` required for local planning.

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

```text
1. Provision secrets
2. PostgreSQL up + network ACL
3. Redis up + network ACL
4. Logical backup of DB (empty schema OK first time)
5. Run migrations (pnpm db:migrate) against production DATABASE_URL
6. Deploy API (+ embedded workers)
7. Verify API /health and /ready
8. Deploy Web with NEXT_PUBLIC_API_BASE_URL = production API
9. Configure edge TLS + CORS_ORIGINS
10. Smoke tests (docs/internal/PHASE_9_SMOKE_TEST.md)
11. Enable optional features (AI / x402) only after smoke green
```

### Migration policy

- **Command:** `DATABASE_URL=… pnpm db:migrate`
- **When:** Before API traffic that requires new schema.
- **Locking:** Drizzle migrator uses a single connection (`max: 1`); do not run concurrent migrate jobs.
- **Startup:** Prefer **migrate as explicit release step**, not silent migrate-on-boot without backup.
- **Never** auto-run destructive down migrations.

### Startup order detail

| Step | Service  | Ready when                                   |
| ---- | -------- | -------------------------------------------- |
| A    | Postgres | accepts connections; migrations applied      |
| B    | Redis    | `PING` ok                                    |
| C    | API      | `/health` 200; `/ready` status ready         |
| D    | Web      | `/api/health` or `/` 200; can fetch API CORS |

---

## 3. Domain and TLS

| Host              | Points to    |
| ----------------- | ------------ |
| `app.example.com` | Web platform |
| `api.example.com` | API platform |

- HTTPS only in production.
- HSTS set by Next production headers.
- API behind reverse proxy: set `TRUST_PROXY=true` only if the proxy is trusted and overwrites `X-Forwarded-For`.
- Do not expose Postgres/Redis ports publicly.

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

Readiness includes postgres/redis/config; intentional pause remains ready with `operationalMode`.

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
