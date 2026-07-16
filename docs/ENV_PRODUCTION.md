# Production Environment Variable Reference (Phase 9)

**Status:** Planning inventory — placeholders only  
**Templates:** `.env.example` (dev), `.env.production.example` (prod), `.env.staging.example` (staging)  
**Staging prep:** `docs/internal/PHASE_9_STAGING_PREP.md`  
**Validate staging:** `pnpm staging:config:check -- --env-file <path>`  
**Never commit real secret values.**

---

## Classification legend

| Class                    | Meaning                                                    |
| ------------------------ | ---------------------------------------------------------- |
| **required secret**      | Must be present in production; fail closed if missing/weak |
| **required non-secret**  | Must be set for correct production behavior                |
| **optional**             | Feature-gated or observability                             |
| **development-only**     | Must not be used as production defaults                    |
| **forbidden in browser** | Never `NEXT_PUBLIC_*`, never shipped to client bundles     |

### Staging tag legend (Phase 9-D)

| Tag                          | Meaning                                        |
| ---------------------------- | ---------------------------------------------- |
| **generate-random**          | Operator generates offline; never commit       |
| **provided-by-host**         | Hosting platform issues after provision        |
| **public-safe**              | May appear in browser / build args             |
| **server-secret**            | API process only                               |
| **testnet-only**             | Staging payment policy (no mainnet without PO) |
| **must-not-use-NEXT_PUBLIC** | Never expose under `NEXT_PUBLIC_*`             |

Staging requires the same strength rules as production for secrets when `NODE_ENV=production`.

---

## Inventory

### Runtime

| Variable                    | Class               | Notes                                                                                  |
| --------------------------- | ------------------- | -------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | required non-secret | Must be `production`                                                                   |
| `APP_ENV`                   | required non-secret | e.g. `production` / `staging`                                                          |
| `PORT`                      | required non-secret | API listen port (default 4000)                                                         |
| `LOG_LEVEL`                 | required non-secret | Prefer `info` in prod                                                                  |
| `PUBLIC_PRODUCT_MODE`       | required non-secret | `production`                                                                           |
| `WEB_BASE_URL`              | required non-secret | Public web origin (HTTPS)                                                              |
| `API_BASE_URL`              | required non-secret | Public API origin (HTTPS)                                                              |
| `CORS_ORIGINS`              | required non-secret | Comma-separated web origins only                                                       |
| `TRUST_PROXY`               | required non-secret | `true` only behind trusted reverse proxy                                               |
| `REPORT_PUBLIC_BASE_URL`    | required non-secret | `https://…/reports`                                                                    |
| `REPORT_DEFAULT_VISIBILITY` | optional            | default `unlisted`                                                                     |
| `START_WORKERS`             | required non-secret | default `true` (co-located workers); set `false` only with a dedicated worker topology |
| `SHUTDOWN_TIMEOUT_MS`       | optional            | default `10000`; forced exit if drain exceeds bound                                    |

### Database

| Variable                         | Class                | Notes                                                                     |
| -------------------------------- | -------------------- | ------------------------------------------------------------------------- |
| `DATABASE_URL`                   | **required secret**  | Postgres URL; private network; prefer SSL                                 |
| `PERSISTENCE_HASH_SECRET`        | **required secret**  | ≥32 chars; reject placeholders; used for idempotency/payment/badge hashes |
| `DATABASE_POOL_MAX`              | optional             | default 10                                                                |
| `DATABASE_IDLE_TIMEOUT_MS`       | optional             | default 10000                                                             |
| `DATABASE_CONNECTION_TIMEOUT_MS` | optional             | default 5000                                                              |
| `TEST_DATABASE_URL`              | **development-only** | Must not be production primary                                            |

### Redis

| Variable    | Class                                                     | Notes                     |
| ----------- | --------------------------------------------------------- | ------------------------- |
| `REDIS_URL` | **required secret** (if passworded) / required non-secret | Private; AUTH recommended |

### Web (browser-safe only)

| Variable                   | Class               | Notes                                                 |
| -------------------------- | ------------------- | ----------------------------------------------------- |
| `NEXT_PUBLIC_APP_NAME`     | required non-secret | Product name                                          |
| `NEXT_PUBLIC_API_BASE_URL` | required non-secret | Public API origin for browser fetch + CSP connect-src |

**Forbidden in browser (examples):** `OPERATOR_TOKEN`, `DEEPSEEK_API_KEY`, `OKX_API_*`, `DATABASE_URL`, `REDIS_URL`, `PERSISTENCE_HASH_SECRET`, any private key, payment secrets.

### AI / DeepSeek

| Variable                              | Class                               | Notes                                     |
| ------------------------------------- | ----------------------------------- | ----------------------------------------- |
| `AI_ENRICHMENT_ENABLED`               | required non-secret                 | default `false`; also gated by DB control |
| `DEEPSEEK_API_KEY`                    | **required secret** when AI enabled | **forbidden in browser**                  |
| `DEEPSEEK_BASE_URL`                   | required non-secret when AI on      | default official API                      |
| `DEEPSEEK_MODEL`                      | required non-secret when AI on      | `deepseek-v4-flash`                       |
| `AI_TIMEOUT_MS`                       | required non-secret when AI on      | **30000** verified live bound             |
| `DEEPSEEK_TIMEOUT_MS`                 | optional alias                      | same as timeout                           |
| `AI_TOTAL_DEADLINE_MS`                | required non-secret when AI on      | **40000** verified live bound             |
| `AI_MAX_OUTPUT_TOKENS`                | required non-secret when AI on      | **1800** verified live bound              |
| `AI_MAX_RETRIES`                      | optional                            | default **1**                             |
| `AI_MAX_INPUT_BYTES`                  | optional                            | default 24000                             |
| `AI_MAX_ESTIMATED_COST_USD_PER_AUDIT` | optional                            | cost ceiling hint                         |

**Runtime disable without redeploy:** set `operational_controls.ai_enrichment_enabled=false` via operator controls (DB-backed). Env flag also gates process start behavior.

### Audit safety / SSRF

| Variable                                   | Class               | Notes                         |
| ------------------------------------------ | ------------------- | ----------------------------- |
| `AUDIT_*` / `TARGET_*` timeouts and limits | required non-secret | Keep production-safe defaults |
| `AUDIT_IP_LITERAL_ALLOWED`                 | required non-secret | must be `false`               |
| `ALLOW_PRIVATE_TARGETS`                    | **forbidden**       | unsupported production bypass |

### Queue

| Variable                      | Class    | Notes          |
| ----------------------------- | -------- | -------------- |
| `AUDIT_QUEUE_MAX_ATTEMPTS`    | optional | default 3      |
| `AUDIT_QUEUE_LEASE_MS`        | optional | default 120000 |
| `AUDIT_QUEUE_ORPHAN_GRACE_MS` | optional | default 60000  |
| `AUDIT_QUEUE_ORPHAN_BATCH`    | optional | default 20     |
| `AUDIT_GLOBAL_CONCURRENCY`    | optional | default 10     |
| `AUDIT_PER_HOST_CONCURRENCY`  | optional | default 1      |

### Rate limits

| Variable                           | Class    | Notes          |
| ---------------------------------- | -------- | -------------- |
| `FREE_PREVIEW_RATE_LIMIT_PER_HOUR` | optional | product policy |
| `PAID_AUDIT_RATE_LIMIT_PER_MINUTE` | optional |                |
| `TARGET_DAILY_AUDIT_LIMIT`         | optional |                |

### x402 / payments

| Variable                              | Class                                          | Notes                                                        |
| ------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------ |
| `X402_ENABLED`                        | required non-secret                            | default **false**                                            |
| `X402_NETWORK` / `X402_CHAIN_ID`      | required non-secret when enabled               | **testnet** `eip155:1952` / `1952` until PO mainnet approval |
| `X402_RPC_URL`                        | required non-secret when enabled               | public or provider RPC                                       |
| `X402_PAY_TO` / `X402_PAY_TO_ADDRESS` | required non-secret when enabled               | server-controlled recipient                                  |
| `X402_PRICE_BASE_UNITS`               | required non-secret when enabled               | integer base units                                           |
| `X402_EXPLORER_TX_BASE_URL`           | required non-secret when enabled               | server-built explorer links only                             |
| `OKX_API_KEY`                         | **required secret** when enabled in production | **forbidden in browser**                                     |
| `OKX_API_SECRET` / `OKX_SECRET_KEY`   | **required secret**                            |                                                              |
| `OKX_API_PASSPHRASE`                  | **required secret**                            |                                                              |
| `X402_SMOKE_CONFIRM`                  | **development-only**                           | never in prod automation                                     |

**Mainnet policy:** Do not switch to `eip155:196` / mainnet unless PRD explicitly requires it **and** product owner separately approves.

### Operator

| Variable            | Class                               | Notes                                       |
| ------------------- | ----------------------------------- | ------------------------------------------- |
| `OPERATOR_TOKEN`    | **required secret** for ops surface | 64 hex or ≥43 base64url; missing/weak → 404 |
| `OPERATOR_LABEL`    | optional                            | non-secret label in operator_events         |
| `ADMIN_AUTH_SECRET` | development-only / unused           | prefer `OPERATOR_TOKEN`                     |

### Retention

| Variable                  | Class    | Notes        |
| ------------------------- | -------- | ------------ |
| `REPORT_RETENTION_DAYS`   | optional | default 90   |
| `EVIDENCE_RETENTION_DAYS` | optional | default 30   |
| `RETENTION_*`             | optional | batch bounds |

### Observability

| Variable                      | Class           | Notes          |
| ----------------------------- | --------------- | -------------- |
| `SENTRY_DSN`                  | optional secret | if used        |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | optional        | metrics/traces |

---

## Fail-closed rules

1. **Production** `PERSISTENCE_HASH_SECRET` missing/placeholder → process refuses start.
2. **Production** `X402_ENABLED=true` without OKX credentials → payment config fail closed.
3. **AI live call** without key/enabled → non-fatal skip/fail advisory; report still completes.
4. **Operator surface** without strong token → routes return **404** (not 401).
5. **Create audit** if Redis limiter unavailable → **503** fail closed.
6. **No** automatic generation of secrets at startup (stability across restarts).

---

## Verification checklist (no secret values printed)

- [ ] No secret uses `NEXT_PUBLIC_*`
- [ ] No private key / wallet seed in any env used by web
- [ ] Operator token only on API/operator hosts
- [ ] Dev placeholder hash secret rejected when `NODE_ENV=production`
- [ ] Staging/production origins use HTTPS in `WEB_BASE_URL`, `API_BASE_URL`, CORS
- [ ] `TRUST_PROXY=true` only when proxy strips client-supplied X-Forwarded-For
- [ ] AI bounds remain 30s / 40s / 1800 tokens unless re-measured
- [ ] x402 remains testnet unless separate PO approval
- [ ] `START_WORKERS=true` and API replica count = 1 (MVP)
- [ ] Staging: `pnpm staging:config:check` PASS before first deploy

---

## Related code

- `packages/config` — `loadApiEnv`, `assertPersistenceHashSecret`
- `packages/ai-enrichment` — `loadAiEnrichmentConfig`, `AI_LIMITS`
- `packages/payments` — `loadX402Config`
- `apps/api` — operator auth, rate limits, workers
- `apps/web/next.config.ts` — CSP connect-src from public API origin
