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

**Current technical status:** Phase 4 deterministic audit engine is implemented in `@agentlint/audit-engine` (orchestrator, checks, score-v1, fixtures) on top of the Phase 3 Target Safety Guard / Safe HTTP client. Public audit HTTP endpoints, DeepSeek enrichment, and paid x402 routes are **not** available yet. Do not treat this repository as a production scanner until those phases ship and the target-safety release gate remains green.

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
brand-assets/          Logo and brand assets
docs/
  public/              Public product documentation
  internal/            Internal engineering docs (not public product surfaces)
  DATABASE.md          Persistence architecture
  TARGET_SAFETY.md     SSRF / target guard documentation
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

| Variable                  | Required for local API                                                    | Description                                                                            |
| ------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Yes                                                                       | PostgreSQL connection string                                                           |
| `TEST_DATABASE_URL`       | For integration tests                                                     | Isolated test DB (name must include `test`)                                            |
| `PERSISTENCE_HASH_SECRET` | Required in production and whenever sensitive persistence hashing is used | HMAC secret for token/idempotency hashes (min 32 chars in production; no placeholders) |
| `REDIS_URL`               | Yes                                                                       | Redis connection string                                                                |
| `PORT`                    | No (default 4000)                                                         | API listen port                                                                        |
| `CORS_ORIGINS`            | No                                                                        | Comma-separated allowed origins                                                        |
| `WEB_BASE_URL`            | No                                                                        | Public web base URL                                                                    |
| `API_BASE_URL`            | No                                                                        | Public API base URL                                                                    |
| `LOG_LEVEL`               | No                                                                        | Pino log level                                                                         |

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
pnpm test:security     # Target Safety Guard / SSRF suite
pnpm test:public-copy
pnpm format:check
pnpm test:e2e          # requires Playwright browsers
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
- **No public audit HTTP route yet** — callers must not expose unguarded outbound fetches.
- **No deterministic scoring / DeepSeek / x402 payment path** in this phase.
- **Do not deploy as a public scanner** until Phase 4+ product routes exclusively use the guard and the release gate remains green.
- Persistence stores hashes of sensitive tokens, not raw secrets; keep `PERSISTENCE_HASH_SECRET` private.

## Integrations

AgentLint is designed to support paid machine-to-machine calls through **x402** on **X Layer**, and agent marketplace invocation patterns. Payment integration is scheduled for a later phase; a Phase 1 compatibility spike lives under `docs/internal/` only.

## Canonical product requirements

`PRD_AGENTLINT.md` at the repository root is the single source of truth for product and technical decisions.

## License

To be defined before public release.
