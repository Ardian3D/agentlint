# Phase 9-D: Staging Deployment Readiness Preparation

**Status:** Preparation complete (bundle + runbooks only)  
**Phase 9 overall:** **not ACCEPTED**  
**Actual staging deployment:** **not performed** by this phase  
**Product owner** configures Git remote, pushes, provisions hosts, enters secrets, and deploys.

**Baselines**

| Item                 | SHA / note                                         |
| -------------------- | -------------------------------------------------- |
| Phase 9 planning     | `c341e9acd384d9c5082051f36a8839c30315b3fb`         |
| Production packaging | `799b0944ab698392e888c211b024f4bb0596e1af`         |
| Dependency hardening | `787382b1e9e4229fd3d0b8b536c153bb15b044a3`         |
| Supply-chain closure | `ea7aa65b817674bf520b55352c3e0c5ca4bc8649`         |
| Phase 9-C            | **PASS**                                           |
| Phase 9-D commit     | `ops: prepare staging deployment workflow` (local) |

**Out of scope for the implementer of this phase**

- `git remote add`, `git push`, `gh repo create`
- Creating cloud resources or accounts
- Entering or printing real secrets
- Deploying images or running migrations against real staging
- Payment, wallet signing, live DeepSeek
- Release tags; marking Phase 9 ACCEPTED

---

## 1. Staging topology (provider-neutral)

### Required components (MVP)

| Component           | Role                                                 | Constraints                                      |
| ------------------- | ---------------------------------------------------- | ------------------------------------------------ |
| **Web**             | Next.js standalone (port 3000)                       | Built with final `NEXT_PUBLIC_API_BASE_URL`      |
| **API**             | Express + co-located workers (port 4000)             | **Replica count = 1**; `START_WORKERS=true`      |
| **PostgreSQL**      | Durable state (audits, payments, controls, jobs)     | v16; private; TLS preferred                      |
| **Redis**           | Queue leases, rate limits, heartbeats                | v7-compatible; private; AUTH/TLS preferred       |
| **Migrate job**     | One-shot `node dist/migrate.js`                      | Never on API start; run exactly once per release |
| **HTTPS edge**      | TLS termination for web + API domains                | No public Postgres/Redis                         |
| **Operator access** | CLI + `OPERATOR_TOKEN` → `/internal/v1/operations/*` | Not publicly linked; fail closed without token   |

```text
                    ┌─────────────────────┐
   users ──────────►│  Web (Next) HTTPS   │
                    │  staging.…          │
                    └──────────┬──────────┘
                               │ NEXT_PUBLIC_API_BASE_URL
                               ▼
                    ┌─────────────────────┐
   browsers ───────►│  API (Express) HTTPS│  replica=1
   operator CLI ───►│  START_WORKERS=true │
                    └───┬─────────────┬───┘
                        │             │
              private   │             │  private
                        ▼             ▼
                 ┌────────────┐ ┌──────────┐
                 │ PostgreSQL │ │  Redis   │
                 │    16      │ │  7       │
                 └────────────┘ └──────────┘

   migrate (one-shot) ──► PostgreSQL only  (before API traffic)
```

### Optional platform mappings (do not create accounts here)

| Layer       | Compatible options (examples)                         | Notes                                     |
| ----------- | ----------------------------------------------------- | ----------------------------------------- |
| Web         | Vercel, Cloudflare Pages, any Node host, Fly, Render  | Rebuild when public API URL changes       |
| API+workers | Railway, Render, Fly.io, single VPS, ECS/one task     | **Pin max replicas = 1**                  |
| PostgreSQL  | Managed PG 16 (Neon, RDS, Railway, Render, Cloud SQL) | Private network / allowlist               |
| Redis       | Managed Redis 7 (Upstash TLS, ElastiCache, Railway)   | No public unauthenticated port            |
| Migrate     | CI job, one-shot container, or host CLI               | Same image family as `Dockerfile.migrate` |

Provider choice is **product-owner**. Requirements above are binding regardless of host.

---

## 2. Environment variable checklist (placeholders only)

Template file: `.env.staging.example`  
Validate: `pnpm staging:config:check -- --env-file <operator-path>`

### Classification tags

| Tag                          | Meaning                                  |
| ---------------------------- | ---------------------------------------- |
| **generate-random**          | Operator generates offline; never commit |
| **provided-by-host**         | Hosting platform issues after provision  |
| **public-safe**              | May appear in browser / build args       |
| **server-secret**            | API process only                         |
| **testnet-only**             | Staging payment policy                   |
| **must-not-use-NEXT_PUBLIC** | Never expose under `NEXT_PUBLIC_*`       |

### A. Web build-time public values

| Variable                   | Tags        | Staging placeholder example             |
| -------------------------- | ----------- | --------------------------------------- |
| `NEXT_PUBLIC_APP_NAME`     | public-safe | `AgentLint`                             |
| `NEXT_PUBLIC_API_BASE_URL` | public-safe | `https://api-staging.agentlint.example` |

### B. API non-secret values

| Variable                 | Tags        | Notes                                      |
| ------------------------ | ----------- | ------------------------------------------ |
| `NODE_ENV`               | public-safe | **must be `production`** on staging images |
| `APP_ENV`                | public-safe | recommend `staging`                        |
| `WEB_BASE_URL`           | public-safe | `https://staging.agentlint.example`        |
| `API_BASE_URL`           | public-safe | `https://api-staging.agentlint.example`    |
| `CORS_ORIGINS`           | public-safe | exact web origin; no `*`                   |
| `TRUST_PROXY`            | public-safe | `true` behind platform proxy               |
| `START_WORKERS`          | public-safe | **`true`**                                 |
| `API_REPLICA_COUNT`      | public-safe | annotation **`1`** (host pin required)     |
| `REPORT_PUBLIC_BASE_URL` | public-safe | `https://staging…/reports`                 |
| `PORT`, `LOG_LEVEL`, …   | public-safe | see `.env.staging.example`                 |

### C. API secrets

| Variable                  | Tags                                                     | Notes                    |
| ------------------------- | -------------------------------------------------------- | ------------------------ |
| `PERSISTENCE_HASH_SECRET` | generate-random, server-secret, must-not-use-NEXT_PUBLIC | ≥32; not dev placeholder |
| `OPERATOR_TOKEN`          | generate-random, server-secret, must-not-use-NEXT_PUBLIC | 64 hex or ≥43 base64url  |

### D. Database / Redis

| Variable       | Tags                                                      | Notes                   |
| -------------- | --------------------------------------------------------- | ----------------------- |
| `DATABASE_URL` | provided-by-host, server-secret, must-not-use-NEXT_PUBLIC | PG16 TLS private        |
| `REDIS_URL`    | provided-by-host, server-secret, must-not-use-NEXT_PUBLIC | Redis7 private          |
| pool timeouts  | public-safe defaults                                      | keep within host limits |

### E. AI

| Variable                | Tags                  | Notes                                    |
| ----------------------- | --------------------- | ---------------------------------------- |
| `AI_ENRICHMENT_ENABLED` | public-safe           | **`false`** until free path smoke passes |
| `DEEPSEEK_*` / bounds   | server-secret when on | 30s / 40s / 1800 verified bounds         |

### F. x402 / testnet

| Variable                         | Tags                                    | Notes                                      |
| -------------------------------- | --------------------------------------- | ------------------------------------------ |
| `X402_ENABLED`                   | public-safe                             | **`false`** until unpaid 402 path verified |
| `X402_NETWORK` / `X402_CHAIN_ID` | testnet-only                            | `eip155:1952` / `1952`                     |
| `X402_PAY_TO*`, RPC, facilitator | public-safe when set                    | recipient not a secret                     |
| `OKX_API_*`                      | server-secret, must-not-use-NEXT_PUBLIC | when payments on                           |

### G. Operator / retention / audit safety

See `.env.staging.example` section G. Retention **apply** remains operator-confirmed (not smoke).

### H. Observability

| Variable                      | Tags            | Notes   |
| ----------------------------- | --------------- | ------- |
| `SENTRY_DSN`                  | optional secret | if used |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | optional        | if used |

---

## 3. Configuration validation command

```bash
# Against operator-supplied env file (never commit real file)
pnpm staging:config:check -- --env-file path/to/staging.env

# Against current process env (CI secret injection)
pnpm staging:config:check
```

**Behavior**

- Reports `PASS` / `FAIL` / `WARN` with **names and reasons only**
- Never prints secret values (only `configured(len=N)`)
- Fails on missing required staging vars
- Validates HTTPS origins; rejects localhost
- Validates operator-token and production hash-secret strength
- Validates payment network consistency (testnet when enabled)
- Validates `START_WORKERS=true` and replica policy
- Rejects secrets under `NEXT_PUBLIC_*`
- Rejects `ALLOW_PRIVATE_TARGETS`, `TEST_DATABASE_URL`

Offline tests: `node --test scripts/staging/check.test.mjs`

---

## 4. GitHub push checklist (product owner only)

**Do not** run remote/push from automation in this phase.

1. [ ] `git status` — working tree clean on intended commit
2. [ ] `git log -10 --oneline` — review latest commits (packaging, 9-C, 9-D)
3. [ ] Decide **private vs public** repository visibility
4. [ ] Create empty GitHub repo in the org/account (product owner)
5. [ ] `git remote add origin <YOUR_REPO_URL>` — **manually**, no real URL in docs
6. [ ] `git push -u origin master` (or main) — **manually**
7. [ ] On GitHub: verify expected files present (Dockerfiles, docs, no `.env`)
8. [ ] Confirm **no** `.env`, `.env.local`, `*.pem`, real secrets in tree (`git ls-files | findstr /i env`)
9. [ ] Enable **secret scanning** + push protection (GitHub settings)
10. [ ] Configure **branch protection** on default branch (required checks when CI exists)
11. [ ] Verify CI workflow starts successfully on push (if configured)
12. [ ] Do **not** create a production release tag until launch gates pass

---

## 5. Database and Redis provisioning guide

### PostgreSQL 16

| Requirement      | Guidance                                                                      |
| ---------------- | ----------------------------------------------------------------------------- |
| Version          | **16**                                                                        |
| TLS              | Require `sslmode=require` (or host equivalent) in URL                         |
| Network          | Private VPC / private network; no public `0.0.0.0:5432`                       |
| Backups          | Enable automated backups; record RPO; pre-migrate checkpoint                  |
| Pool             | Set `DATABASE_POOL_MAX` ≤ host max_connections / replicas                     |
| Migration user   | Role that can CREATE/ALTER on app schema; prefer least privilege post-migrate |
| Timezone         | Prefer UTC (`timezone=UTC`)                                                   |
| Provided-by-host | Host, port, db name, user, password → `DATABASE_URL`                          |

### Redis 7-compatible

| Requirement      | Guidance                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| Version          | 7.x compatible                                                                                                       |
| Network / TLS    | Private; `rediss://` when available                                                                                  |
| Auth             | Require password; no public unauthenticated port                                                                     |
| Eviction         | Prefer **noeviction** or careful policy — leases/queues must not be silently dropped under pressure without alerting |
| Persistence      | AOF/RDB per host defaults; understand restart recovery                                                               |
| Reconnect        | App reconnects; readiness fails closed if Redis down for create path                                                 |
| Provided-by-host | `REDIS_URL`                                                                                                          |

**Do not provision from this repository.**

---

## 6. Domain, HTTPS, CORS, and proxy

### Placeholder domains

| Role | Placeholder                             |
| ---- | --------------------------------------- |
| Web  | `https://staging.agentlint.example`     |
| API  | `https://api-staging.agentlint.example` |

### DNS

- `A`/`AAAA` or `CNAME` for web hostname → web platform
- `A`/`AAAA` or `CNAME` for API hostname → API platform
- Do not point public DNS at Postgres/Redis

### TLS

- Prefer platform automatic certificates (Let's Encrypt / managed)
- Force HTTPS; redirect HTTP → HTTPS at edge
- Staging HSTS optional but recommended once domains stable

### Build-time public API URL

- `NEXT_PUBLIC_API_BASE_URL` is **baked into** the web image at build
- Changing API hostname requires **rebuild/redeploy web**
- Must match `API_BASE_URL` origin (config check enforces)

### CORS

```text
CORS_ORIGINS=https://staging.agentlint.example
WEB_BASE_URL=https://staging.agentlint.example
```

- Exact origin match; **no wildcard** with credentials model
- Staging API must not list production web origin unless intentional

### CSP `connect-src`

- Next production headers derive connect-src from `NEXT_PUBLIC_API_BASE_URL`
- Browser must be allowed to call staging API origin only

### `TRUST_PROXY`

- Set `TRUST_PROXY=true` when a trusted reverse proxy sets/overwrites `X-Forwarded-For` and `X-Forwarded-Proto`
- If false behind a proxy, rate-limit IP attribution may be wrong

### Post-deploy diagnostics

| Symptom                  | Check                                            |
| ------------------------ | ------------------------------------------------ |
| Browser CORS error       | `CORS_ORIGINS` exact match including scheme/host |
| CSP console block        | rebuild web with correct public API URL          |
| Mixed content            | all assets/API HTTPS                             |
| Wrong client IP / limits | `TRUST_PROXY` + proxy XFF overwrite              |
| Health OK, ready fail    | Postgres/Redis network or secrets                |
| Report URLs wrong host   | `REPORT_PUBLIC_BASE_URL` / `WEB_BASE_URL`        |

---

## 7. Migration and deployment order (exact)

1. **Provision** PostgreSQL and Redis (private).
2. **Record** backup/checkpoint (empty DB OK first time).
3. **Run** `pnpm staging:config:check -- --env-file …` → must PASS.
4. **Build/publish** migrate image **or** prepare `pnpm db:migrate:production` with staging `DATABASE_URL`.
5. **Run migration exactly once.** On failure → **stop rollout**.
6. **Deploy API** with **one replica**, `START_WORKERS=true`, production `NODE_ENV`.
7. **Verify** `GET /health`, `GET /ready`, worker heartbeat (operator status if token set).
8. **Build/deploy web** with final staging `NEXT_PUBLIC_API_BASE_URL`.
9. **Verify** web `/api/health`.
10. **Execute** no-payment smoke: `pnpm staging:smoke -- --web-url … --api-url …`
11. **Enable AI** only after deterministic free path works (`AI_ENRICHMENT_ENABLED` + key).
12. **Enable testnet payment** only after unpaid 402 path verified (`X402_ENABLED`).

**Rules**

- Migration failure **stops** the rollout.
- Application containers **must not** migrate automatically on start.
- Do not horizontal-scale API in MVP.

---

## 8. Staging smoke command

```bash
pnpm staging:smoke -- \
  --web-url https://staging.agentlint.example \
  --api-url https://api-staging.agentlint.example

# Args only (offline)
pnpm staging:smoke -- --web-url https://staging.agentlint.example \
  --api-url https://api-staging.agentlint.example --dry-run-args

# Skip free audit create (infra-only)
pnpm staging:smoke -- --web-url … --api-url … --skip-audit
```

**Covered without payment / live AI**

- Web HTTPS health; API `/health` + `/ready`; PG/Redis via ready
- Public landing; invalid URL; SSRF `127.0.0.1`
- Public-safe errors; free audit + poll + report (unless skipped)
- READY/NOT READY manual note when report present
- `pnpm test:public-copy` on release tree
- Operator no/wrong token → 404-class
- No secrets in responses; CORS evil origin; CSP; HTTP→HTTPS; report origin

**Explicitly not called:** DeepSeek, paid replay, wallet, retention apply, arbitrary private targets.

Manual companion: `docs/internal/PHASE_9_SMOKE_TEST.md`

---

## 9. R-033 restart / recovery test plan (do not run until staging exists)

**Goal:** Prove co-located worker topology recovers without duplicate audits or orphaned jobs.

| Step | Action                                                                  | Expect                           |
| ---- | ----------------------------------------------------------------------- | -------------------------------- |
| 1    | Confirm hosting **API replicas = 1**                                    | Single process                   |
| 2    | Create fixture-safe free audit (approved public target)                 | Job queued / processing          |
| 3    | While work is active or leased, restart/terminate API                   | Platform restarts single replica |
| 4    | Observe readiness during drain                                          | `/ready` → not_ready / draining  |
| 5    | Confirm active outbound work is **bounded** (timeouts)                  | No unbounded hang                |
| 6    | After Postgres/Redis available, job restores or safely finalizes        | Terminal or reclaimed lease      |
| 7    | Confirm **no duplicate** audit execution for same idempotency key       | Single authoritative result      |
| 8    | Payment reconciliation idempotent using **fixtures only** (no live pay) | Safe re-run                      |
| 9    | Heartbeats recover on operator status / ready                           | Fresh after restart              |
| 10   | No permanent orphan beyond orphan grace + recovery                      | Queue drains                     |

No live payment. No arbitrary internal target scan.

---

## 10. Observability checklist (provider-neutral)

| Signal                   | Safe test condition                                     |
| ------------------------ | ------------------------------------------------------- |
| Uptime web `/api/health` | Synthetic GET every 1–5 min                             |
| Uptime API `/health`     | Synthetic GET                                           |
| Uptime API `/ready`      | Synthetic; alert on not_ready sustained                 |
| Structured logs          | Request ID present; no secrets/prompts/responses        |
| Request ID correlation   | Trace one free audit create → worker logs               |
| Worker heartbeat stale   | Stop API briefly in staging; alert fires; recover       |
| Queue backlog            | Pause execution control; depth rises; resume            |
| Audit failure rate       | Invalid target batch (public-safe); rate alert          |
| AI timeout/failure       | Only if AI on: force short timeout in staging           |
| PostgreSQL / Redis down  | Controlled network deny; ready fails; create 503        |
| Payment anomaly          | Fixture-only counters; no live settle                   |
| Disk / memory / CPU      | Platform metrics; restart under memory pressure (R-033) |

**Logging ban:** raw DeepSeek prompts/responses, `OPERATOR_TOKEN`, DB URLs, OKX secrets.

Do **not** configure an external vendor from this phase.

---

## 11. R-036 and R-037 release gates

### R-036 (OS CVE temporary acceptance)

- Retain documented temporary OS-CVE acceptance (expire **2026-10-16**).
- Record image IDs at each rebuild (see `reports/PHASE_9_REPORT.md` § final digests).
- Rebuild/rescan when Debian/Node base updates:

```bash
pnpm packaging:build
pnpm supply-chain:scan-images
pnpm packaging:validate
```

- **Do not claim** OS CVEs are fixed until fixed versions exist and rescan is clean.

### R-037 (license / metadata review)

| Package / path                            | In web final image?       | In API final image? | Practical options                           |
| ----------------------------------------- | ------------------------- | ------------------- | ------------------------------------------- |
| `ua-parser-js` (AGPL path via RainbowKit) | Likely via wallet UI deps | Unlikely primary    | Replace wallet stack; isolate; legal accept |
| MetaMask unknown metadata                 | Connector path            | No                  | Remove unused connectors; document          |
| `sharp` host/dev metadata                 | Often Next image pipeline | No                  | Pin platform; document host vs image        |

- Produce PO review sheet: `docs/internal/DEPENDENCY_AUDIT.md` + `THIRD_PARTY_NOTICES.md`
- **No legal conclusion** in this phase
- **Final commercial launch blocked** until PO/legal explicit resolve/accept
- **Staging is allowed** while R-037 remains OPEN

---

## 12. Related commands and docs

| Artifact                                    | Purpose               |
| ------------------------------------------- | --------------------- |
| `pnpm staging:config:check`                 | Env validation        |
| `pnpm staging:smoke`                        | Live staging smoke    |
| `.env.staging.example`                      | Placeholder inventory |
| `docs/DEPLOYMENT.md`                        | Deploy order          |
| `docs/ENV_PRODUCTION.md`                    | Env reference         |
| `docs/OPERATIONS.md`                        | Ops controls          |
| `docs/internal/PHASE_9_SMOKE_TEST.md`       | Manual smoke matrix   |
| `docs/internal/PHASE_9_LAUNCH_CHECKLIST.md` | Launch gates          |
| `reports/PHASE_9_REPORT.md`                 | Phase status          |
