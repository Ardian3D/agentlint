# AgentLint

**Test your agent before users do.**

AgentLint is a production platform for agent-readiness audits. Builders of AI agents, MCP services, public APIs, ASPs, and agent-native applications can validate endpoints before launch and receive evidence-backed findings, a readiness score, and remediation guidance.

AgentLint is a readiness scanner, not a penetration test or formal security certification.

## Overview

Planned product capabilities:

- Agent Readiness Score (0–100) with grade and subscores
- Deterministic technical checks with evidence
- Reliability and latency measurements
- Schema / response validity checks
- Basic security-hygiene findings (with redaction)
- x402 readiness signals
- Marketplace listing clarity feedback
- Shareable report and badge

**Current technical status:** Phases 1–8 are implemented. Phase 8 (operations, analytics, and abuse controls) is **ACCEPTED** (product-owner + security manual review, 2026-07-15; final accepted source `dfd0894334282e2f21109ee77000c87f270144a8`). Phase 9 (hardening and production deployment) is **in planning** — architecture, env inventory, and runbooks exist; production deploy has not started and Phase 9 is not accepted. Phase 4 deterministic audit engine (`@agentlint/audit-engine`), Phase 5 constrained DeepSeek enrichment (`@agentlint/ai-enrichment`, disabled by default), Phase 6 public web product + public/unlisted report APIs (`apps/web`, `apps/api`), Phase 7 **testnet-only** x402 V2 payment gating (`@agentlint/payments`, `POST /asp/v1/audit`), and Phase 8 DB-backed kill switches, denylist, quotas, protected internal operator API, retention dry-run/apply are available. **x402 is disabled by default** (`X402_ENABLED=false`). Operator surface is **disabled** unless a strong server-side `OPERATOR_TOKEN` is set. Ownership verification and public admin dashboards are not available.

## Monorepo structure

```text
apps/
  web/                 Next.js 16 product website
  api/                 Express API (health, readiness; paid routes later)
packages/
  shared/              Shared types, domain Zod schemas, error envelope
  config/              Zod environment validation
  database/            Drizzle schema, migrations, repositories
  ui/                  Design tokens and UI foundation
  audit-engine/        Target Safety Guard + Safe HTTP + deterministic engine (Phase 3–4)
  ai-enrichment/       Constrained DeepSeek enrichment (Phase 5; optional)
  payments/            x402 V2 payment gating (Phase 7; testnet; disabled by default)
brand-assets/          Logo and brand assets
docs/
  public/              Public product documentation
  internal/            Internal engineering docs (not public product surfaces)
  DATABASE.md          Persistence architecture
  TARGET_SAFETY.md     SSRF / target guard documentation
  AUDIT_ENGINE.md      Deterministic engine
  AI_ENRICHMENT.md     AI enrichment architecture and invariants
  WEB_PRODUCT.md       Public web product and API (Phase 6)
  PUBLIC_REPORTS.md    Public/unlisted report model (Phase 6)
  X402_PAYMENTS.md     x402 V2 testnet payments (Phase 7)
  OPERATIONS.md        Operator controls and runbook (Phase 8)
  ABUSE_CONTROLS.md    Rate limits, denylist, concurrency (Phase 8)
  ANALYTICS.md         Protected operational metrics (Phase 8)
  RETENTION.md         Bounded retention policy (Phase 8)
  PRODUCTION_ARCHITECTURE.md  Service boundaries (Phase 9 planning)
  ENV_PRODUCTION.md    Production env/secret inventory (Phase 9)
  DEPLOYMENT.md        Deploy runbook (Phase 9 planning)
  ROLLBACK.md          Rollback runbook (Phase 9 planning)
  BACKUP_RESTORE.md    Backup/restore (Phase 9 planning)
scripts/public-copy/   Public identity language scanner
tests/                 Cross-cutting test notes
```

## Requirements

| Tool    | Version                                               |
| ------- | ----------------------------------------------------- |
| Node.js | 22 (see `.nvmrc`; engines `>=20.9.0 <23`)             |
| pnpm    | 11.x (see `packageManager` in root `package.json`)    |
| Docker  | Optional but recommended for local PostgreSQL + Redis |

## Installation

```bash
# Enable Corepack if needed, then install workspace deps
corepack enable
pnpm install
```

Copy environment template once:

```bash
cp .env.example .env
```

Default local credentials in `.env.example` are **development only**. Never commit real secrets.
`.env` is gitignored; keep `.env.example` as the committed template.

`pnpm dev:api` (and `pnpm start` for the API) automatically loads the repository-root `.env` when present.
You do **not** need to export `DATABASE_URL` / `REDIS_URL` in PowerShell for each session.
Existing shell or hosting environment variables always win over `.env` values.
Production should inject configuration via the host platform — do not rely on committing secrets.

## Environment setup

Key variables (see `.env.example` for the full list):

| Variable                  | Required for local API                                                    | Description                                                                                              |
| ------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Yes                                                                       | PostgreSQL connection string                                                                             |
| `TEST_DATABASE_URL`       | For integration tests                                                     | Isolated test DB (name must include `test`)                                                              |
| `PERSISTENCE_HASH_SECRET` | Required in production and whenever sensitive persistence hashing is used | HMAC secret for token/idempotency hashes (min 32 chars in production; no placeholders)                   |
| `REDIS_URL`               | Yes                                                                       | Redis connection string                                                                                  |
| `PORT`                    | No (default 4000)                                                         | API listen port                                                                                          |
| `CORS_ORIGINS`            | No                                                                        | Comma-separated allowed origins                                                                          |
| `WEB_BASE_URL`            | No                                                                        | Public web base URL                                                                                      |
| `API_BASE_URL`            | No                                                                        | Public API base URL                                                                                      |
| `LOG_LEVEL`               | No                                                                        | Pino log level                                                                                           |
| `AI_ENRICHMENT_ENABLED`   | No (default **false**)                                                    | When true, live DeepSeek enrichment may run if `DEEPSEEK_API_KEY` is set                                 |
| `DEEPSEEK_API_KEY`        | Only if AI enabled for live calls                                         | Server-only; never commit real keys; not required for `pnpm ai:fixture`                                  |
| `DEEPSEEK_BASE_URL`       | No                                                                        | HTTPS only (default `https://api.deepseek.com`)                                                          |
| `OPERATOR_TOKEN`          | No (operator surface off if unset)                                        | Server-only bearer for `/internal/v1/operations/*`; 64 hex or ≥43 base64url (32 bytes); never in browser |
| `OPERATOR_LABEL`          | No (default `operator`)                                                   | Safe label stored on operator events (not a secret)                                                      |
| `DEEPSEEK_MODEL`          | No                                                                        | Default `deepseek-v4-flash`                                                                              |
| `AI_TIMEOUT_MS`           | No                                                                        | Provider timeout (default 30000)                                                                         |
| `AI_MAX_OUTPUT_TOKENS`    | No                                                                        | Output token ceiling (default 1800)                                                                      |
| `AI_MAX_RETRIES`          | No                                                                        | Bounded retries (default 1)                                                                              |

Server-only secrets must never be prefixed with `NEXT_PUBLIC_`.

## Docker services

PostgreSQL and Redis for local development:

```bash
docker compose up -d
docker compose ps
docker compose down   # stop when finished; Postgres volume retained by default
```

Security defaults:

- PostgreSQL bound to `127.0.0.1:5432` only
- Redis bound to `127.0.0.1:6379` only
- Named volume for Postgres data only
- Redis is ephemeral locally (no RDB/AOF, no named volume)
- Local development credentials only

## Development commands

```bash
pnpm dev          # web + api via Turborepo
pnpm dev:web      # Next.js on http://localhost:3000
pnpm dev:api      # Express on http://localhost:4000 (loads root .env)
```

Health checks:

```bash
# Web
curl http://localhost:3000/api/health

# API process health
curl http://localhost:4000/health

# API dependency readiness (Postgres + Redis + config)
curl http://localhost:4000/ready
```

## Database commands

```bash
pnpm db:generate   # generate Drizzle migrations from schema
pnpm db:migrate    # apply migrations to DATABASE_URL
pnpm db:seed       # load idempotent development sample fixture
pnpm db:studio     # open Drizzle Studio (local development)
```

See `docs/DATABASE.md` for schema, privacy rules, and test database safety.

## Testing commands

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:unit
pnpm test:integration
pnpm test:security        # Target Safety Guard / SSRF suite
pnpm test:architecture    # engine + AI isolation boundaries
pnpm test:engine          # deterministic engine suite
pnpm test:ai              # AI enrichment unit/integration (mock provider)
pnpm test:web             # web unit tests (validation, polling)
pnpm test:api             # API unit + integration
pnpm test:accessibility   # Playwright accessibility baseline
pnpm test:public-copy
pnpm format:check
pnpm audit:fixture        # offline Phase 4 scoring fixtures
pnpm ai:fixture           # offline Phase 5 AI enrichment fixtures (no API key)
pnpm test:e2e             # requires Playwright browsers
```

Optional live DeepSeek smoke (may incur cost; **not** required for CI/acceptance):

```bash
pnpm ai:smoke
```

Install Chromium for E2E when needed:

```bash
pnpm exec playwright install chromium
```

## Build commands

```bash
pnpm build
pnpm format
```

## Public / internal documentation boundary

| Path                                                                            | Audience                                 |
| ------------------------------------------------------------------------------- | ---------------------------------------- |
| `README.md`, `docs/public/`                                                     | Public product documentation             |
| `docs/internal/`, `reports/`, `submission-checklist/`, `launch-notes/internal/` | Internal engineering and operations only |

Public surfaces must not include competition, award, or temporary-campaign framing. CI runs `pnpm test:public-copy` to enforce this.

## Security warning

- **Target Safety Guard (Phase 3)** and **deterministic audit engine (Phase 4)** are available as a library (`@agentlint/audit-engine`). See `docs/TARGET_SAFETY.md` and `docs/AUDIT_ENGINE.md`. Run offline fixtures with `pnpm audit:fixture`.
- **Constrained AI enrichment (Phase 5)** is available as `@agentlint/ai-enrichment`. AI is **disabled by default**, never changes scores/findings, and stores output only in `ai_enrichments`. See `docs/AI_ENRICHMENT.md`. Offline: `pnpm ai:fixture`.
- **Public web product (Phase 6)** exposes `POST/GET /api/v1/audits` and `GET /api/v1/reports/:handle` with rate limits, opaque public handles, and unlisted default visibility. See `docs/WEB_PRODUCT.md` and `docs/PUBLIC_REPORTS.md`.
- **No public DeepSeek mutation route** — callers cannot submit AI output; enrichment is server-orchestrated and optional.
- **x402 V2 paid path (Phase 7)** — `POST /asp/v1/audit` on **X Layer testnet only** when `X402_ENABLED=true`. Free preview remains `POST /api/v1/audits`. Offline fixtures: `pnpm x402:fixture`. See `docs/X402_PAYMENTS.md`.
- Public product routes use the Target Safety Guard only; private-target bypass and fixture mode are not available on the public API.
- Persistence stores hashes of sensitive tokens, not raw secrets; keep `PERSISTENCE_HASH_SECRET` private. Never put DeepSeek keys or payment private keys in client bundles.

## Integrations

AgentLint supports paid machine-to-machine calls through **x402 V2** on **X Layer testnet** (Phase 7). Production paid mode is off by default and refuses mainnet while Phase 7 constraints apply. See `docs/X402_PAYMENTS.md` and `docs/internal/PHASE_7_X402_XLAYER_COMPATIBILITY.md`.

## Canonical product requirements

`PRD_AGENTLINT.md` at the repository root is the single source of truth for product and technical decisions.

## License

To be defined before public release.
