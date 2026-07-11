# Phase 2 Report: Database, Domain Types, and Persistence

## 1. Phase Status

| Field                   | Value                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| **Status**              | **Completed**                                                                                    |
| **Date**                | 2026-07-12                                                                                       |
| **Local branch**        | `master`                                                                                         |
| **Starting commit SHA** | `6b8d022e02a997d23c3fc22fbcff1000f9b71036` (`fix: finalize phase 1 infrastructure verification`) |
| **Ending commit SHA**   | `a3cc8dc1bf574875f66b7c93feca73e2cf483f4b` (`feat: implement phase 2 data persistence`)          |
| **PRD version**         | 1.1 (`PRD_AGENTLINT.md`)                                                                         |
| **Drizzle ORM**         | 0.44.x (`drizzle-orm@^0.44.2`, resolved 0.44.7)                                                  |
| **Drizzle Kit**         | `^0.31.1`                                                                                        |
| **PostgreSQL version**  | 16.14 (`postgres:16-alpine`)                                                                     |

## 2. Objective

Build a type-safe persistence foundation for AgentLint: real PostgreSQL schema and migrations, domain Zod contracts, injectable repositories, immutable report finalization, idempotency at the data layer, re-audit comparison helpers, safe seed data, and PostgreSQL integration tests — **without** implementing the audit engine, DeepSeek, x402 payment routes, SSRF guard, or Phase 3+ product features.

## 3. Starting Condition

| Item                | Condition at Phase 2 start                                          |
| ------------------- | ------------------------------------------------------------------- |
| Phase 1             | Accepted; monorepo, API `/health` + `/ready`, Docker Postgres/Redis |
| Working tree        | Phase 1 follow-ups committed as `6b8d022`                           |
| Git remote          | None                                                                |
| `packages/database` | Did not exist                                                       |
| Schema / migrations | None                                                                |
| Domain Zod models   | Error envelope only in `@agentlint/shared`                          |

## 4. Work Completed

1. Expanded `@agentlint/shared` with domain enums, JSONB Zod schemas, audit state transitions, and `DomainError` codes.
2. Created `@agentlint/database` with Drizzle schema for all PRD §22 tables, enums, indexes, and check constraints.
3. Implemented connection pool client, repositories (DI via constructor), report finalization service, re-audit comparison service.
4. Implemented hashing (SHA-256 + HMAC-SHA256), public slug/token generators, evidence redaction guard, DB error sanitization.
5. Generated and applied migration `0000_mushy_kree.sql` on empty development database.
6. Added idempotent development seed (`https://example.com/api/agent` sample fixture).
7. Added unit + PostgreSQL integration tests with test-database safety guards.
8. Documented architecture in `docs/DATABASE.md` and delete policy in `docs/ADR-004-delete-and-retention-policy.md`.
9. Wired root scripts (`db:generate`, `db:migrate`, `db:seed`, `db:studio`, `format:check`), `.env.example`, Docker init for `agentlint_test`, CI migrate + test DB.
10. API readiness continues to use pool `ping` via shared database client foundation; response contract unchanged.
11. Ran full validation suite (lint, typecheck, unit/integration tests, public-copy, format, build) and verified `/health` + `/ready`.

## 5. Files Changed

| File                                               | Change                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `packages/database/**`                             | New package: schema, migrations, client, repositories, services, utils, seed, migrate, tests |
| `packages/database/migrations/0000_mushy_kree.sql` | Initial SQL migration                                                                        |
| `packages/database/drizzle.config.ts`              | Drizzle Kit config                                                                           |
| `packages/shared/src/domain/**`                    | Domain enums, JSON schemas, state transitions, errors, unit tests                            |
| `packages/shared/src/index.ts`                     | Re-export domain contracts                                                                   |
| `packages/config/src/env.ts`                       | Pool + optional `PERSISTENCE_HASH_SECRET` / `TEST_DATABASE_URL`                              |
| `apps/api/src/db.ts`                               | Uses `@agentlint/database` client foundation                                                 |
| `apps/api/src/server.ts`                           | Pool options from env                                                                        |
| `apps/api/package.json`                            | Depends on `@agentlint/database`                                                             |
| `package.json`                                     | `db:*` scripts + `format:check`                                                              |
| `pnpm-lock.yaml`                                   | Drizzle / package lock updates                                                               |
| `docker-compose.yml`                               | Mount Postgres init for `agentlint_test`                                                     |
| `docker/postgres/init-test-db.sql`                 | Create test database on first volume init                                                    |
| `.env.example`                                     | `TEST_DATABASE_URL`, `PERSISTENCE_HASH_SECRET`, pool settings                                |
| `.github/workflows/ci.yml`                         | Test DB create, migrate, format check                                                        |
| `docs/DATABASE.md`                                 | Persistence documentation + ERD                                                              |
| `docs/ADR-004-delete-and-retention-policy.md`      | FK/delete/retention ADR                                                                      |
| `README.md`                                        | Phase 2 status, database commands, env table                                                 |
| `reports/PHASE_2_REPORT.md`                        | This report                                                                                  |
| Prettier formatting                                | Applied across repo so `format:check` passes                                                 |

## 6. Data Architecture

### Tables

Nine application tables: `audit_targets`, `audits`, `audit_runs`, `findings`, `reports`, `payment_events`, `ai_enrichments`, `ownership_challenges`, `usage_events`.

### Relationships

- Target 1—N audits (RESTRICT on target delete)
- Audit 1—N runs / findings / usage events
- Audit 1—1 report and 1—1 AI enrichment (MVP)
- Audit 1—N payment events (RESTRICT delete)
- Target 1—N ownership challenges (CASCADE with target)

### Enums

PostgreSQL enums mirror shared Zod unions: audit source/status/mode, visibility, severity, category, finding source, confidence, payment/AI/ownership statuses, grade A/B/C/D/F.

### JSONB contracts

Validated via Zod before write: input snapshot, score breakdown, limitations, evidence (requires `redacted`), report snapshot `report-v1`, AI validated output, usage properties, response shape, redirect chain.

### Privacy boundaries

No full bodies, raw secrets, raw idempotency keys, raw payment proofs, raw badge/ownership tokens, or credentialed URLs. Errors redact connection strings.

## 7. Migration

| Item                        | Value                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Migration name              | `0000_mushy_kree`                                                                                              |
| Tables created              | 9 (+ PG enums)                                                                                                 |
| Constraints                 | Score range, non-negative metrics/penalty/tokens/cost, unique pairs, partial unique idempotency/payment hashes |
| Indexes                     | As required by Phase 2 brief (target hash/hostname, audit status/fingerprint, public slug, etc.)               |
| Migration command           | `pnpm db:migrate`                                                                                              |
| Database-empty verification | Applied successfully on fresh `agentlint` database after Docker start                                          |

## 8. Repository Architecture

- Repositories take `Database` (Drizzle) in the constructor — no hidden global singleton.
- Transactions via `client.transaction(fn)`.
- PostgreSQL errors mapped to `DomainError` with sanitized messages.
- Row types stay internal; mappers produce domain models; public DTO schemas live in shared for later API use.
- No HTTP, UI, DeepSeek, or outbound network logic in repositories.

## 9. Idempotency

| Rule                             | Behavior                                                                 |
| -------------------------------- | ------------------------------------------------------------------------ |
| Hashing                          | HMAC-SHA256(`PERSISTENCE_HASH_SECRET`, raw key) → `idempotency_key_hash` |
| Unique constraint                | Partial unique index where hash IS NOT NULL                              |
| Same key + same fingerprint      | Return existing audit (`created: false`)                                 |
| Same key + different fingerprint | `IDEMPOTENCY_CONFLICT`                                                   |
| Race handling                    | Insert → unique violation → re-read + fingerprint compare                |

## 10. Immutable Report

- `ReportPersistenceService.finalizeReport` requires completed audit, Zod-valid snapshot, single transaction.
- Duplicate finalize → `REPORT_ALREADY_FINALIZED`.
- Visibility updates via dedicated method only (snapshot unchanged).
- Public slug ≥ 128-bit entropy; badge token ≥ 192-bit, returned once, hash stored.

## 11. Re-Audit Comparison

`compareWithPreviousCompleted` / `compareAudits` produce:

- `scoreDelta`
- `resolvedFindingKeys` / `newFindingKeys` / `unchangedFindingKeys` (stable keys)
- Does not mutate previous audits or auto-publish history

## 12. Seed Data

| Entity          | Count / note                                                |
| --------------- | ----------------------------------------------------------- |
| Target          | `https://example.com/api/agent`                             |
| Audit           | 1 completed internal sample                                 |
| Runs            | 3 (sample_index 0..2)                                       |
| Findings        | 3 deterministic samples                                     |
| Report          | 1 finalized unlisted                                        |
| AI enrichment   | 1 `skipped`                                                 |
| Usage events    | `audit.completed` + `seed.fixture_loaded` marker            |
| Domain          | Reserved `example.com` only                                 |
| Second seed run | Skips when marker present                                   |
| Sensitive data  | None; marked `development_sample` / fixture properties only |

## 13. Environment Variables

| Variable                         | Required                                                                  | Secret            | Description                                             |
| -------------------------------- | ------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------- |
| `DATABASE_URL`                   | Yes (API/migrate/seed)                                                    | Yes (credentials) | Primary PostgreSQL URL                                  |
| `TEST_DATABASE_URL`              | Integration tests                                                         | Yes               | Isolated test DB (`agentlint_test`)                     |
| `PERSISTENCE_HASH_SECRET`        | Required in production and whenever sensitive persistence hashing is used | Yes               | HMAC secret for sensitive hashes (min 32 in production) |
| `DATABASE_POOL_MAX`              | No                                                                        | No                | Pool size (default 10)                                  |
| `DATABASE_IDLE_TIMEOUT_MS`       | No                                                                        | No                | Idle timeout                                            |
| `DATABASE_CONNECTION_TIMEOUT_MS` | No                                                                        | No                | Connect timeout                                         |
| `REDIS_URL`                      | Yes (API readiness)                                                       | Context-dependent | Unchanged from Phase 1                                  |

## 14. Security and Privacy Review

| Control                  | Status                                                     |
| ------------------------ | ---------------------------------------------------------- |
| Raw token storage        | Only hashes for badge/ownership/idempotency/payment refs   |
| URL storage              | Credential-bearing URLs rejected by guard                  |
| Evidence storage         | Requires `redacted`; rejects unredacted secret-like values |
| JSON validation          | Zod before insert                                          |
| Database error redaction | URL/password scrubbed                                      |
| Test database guard      | Name/host/prod URL checks                                  |
| Hash secret handling     | Production rejects insecure defaults                       |
| Public slug entropy      | ≥ 128 bits                                                 |

## 15. Tests Added

### Unit

- Hashing / HMAC / production secret rejection
- Public slug entropy
- Redaction guard
- Test DB safety guard
- Re-audit pure comparison
- Shared domain enums + transitions + JSON schemas

### Integration (real PostgreSQL)

- Migration tables present
- Target create/dedupe
- Audit create + idempotency match/conflict
- Runs + findings + unique constraints
- Report finalize + duplicate reject + slug lookup + visibility
- Invalid state transition
- Re-audit comparison + history retention
- Check constraints
- Payment/AI metadata without raw secrets
- Transaction rollback

### Migration / seed / constraints / transactions / security

Covered by integration suite + seed double-run verification.

## 16. Commands Executed

```text
git status / commit (Phase 1 follow-up)
pnpm install
docker compose up -d
pnpm db:generate
pnpm db:migrate
pnpm db:seed  (×2)
pnpm lint
pnpm typecheck
pnpm test
pnpm test:unit
pnpm test:integration
pnpm test:public-copy
pnpm format
pnpm format:check
pnpm build
Invoke-RestMethod http://127.0.0.1:4000/health
Invoke-RestMethod http://127.0.0.1:4000/ready
docker exec … psql verification queries
```

## 17. Exact Command Results

| Command                 | Exit Code | Result                                                   |
| ----------------------- | --------: | -------------------------------------------------------- |
| `pnpm install`          |         0 | Workspace deps including Drizzle installed               |
| `docker compose up -d`  |         0 | Postgres + Redis healthy                                 |
| `pnpm db:generate`      |         0 | `0000_mushy_kree.sql`                                    |
| `pnpm db:migrate` (dev) |         0 | Applied                                                  |
| `pnpm db:seed` first    |         0 | Seed completed                                           |
| `pnpm db:seed` second   |         0 | Skipped (marker found)                                   |
| `pnpm lint`             |         0 | 12/12 turbo tasks                                        |
| `pnpm typecheck`        |         0 | 12/12 turbo tasks                                        |
| `pnpm test`             |         0 | All packages green; database 10 integration + unit suite |
| `pnpm test:unit`        |         0 | Pass                                                     |
| `pnpm test:integration` |         0 | Database 10 tests; API 3 tests                           |
| `pnpm test:public-copy` |         0 | PASS (9 files scanned)                                   |
| `pnpm format:check`     |         0 | After `pnpm format`                                      |
| `pnpm build`            |         0 | API + web + packages                                     |
| `GET /health`           |  HTTP 200 | `status: ok`                                             |
| `GET /ready`            |  HTTP 200 | `status: ready`, postgres+redis reachable                |

Exact package test counts re-verified:

| Package / suite                   |                             Tests |
| --------------------------------- | --------------------------------: |
| `@agentlint/database` unit        |                         16 passed |
| `@agentlint/database` integration |                         10 passed |
| `@agentlint/shared`               |                         13 passed |
| `@agentlint/config`               |                         11 passed |
| `@agentlint/api`                  | 4 passed (3 integration + 1 unit) |
| Others (web/audit-engine)         |    Prior Phase 1 tests still pass |

## 18. Database Verification

| Check                 | Result                                                      |
| --------------------- | ----------------------------------------------------------- |
| Tables                | 9 application tables present                                |
| Migration tracking    | Drizzle migrator applied journal entry                      |
| Seed row counts       | targets=1, audits=1, findings=3, reports=1, runs=3, usage=2 |
| Indexes / constraints | Created by migration; exercised in integration tests        |
| Foreign keys          | Present; restrict/cascade policies as ADR-004               |
| Secrets displayed     | None in this report                                         |

## 19. Git Status

| Item         | Value                                                            |
| ------------ | ---------------------------------------------------------------- |
| Local commit | Phase 1 end `6b8d022…`; Phase 2 commit created after this report |
| Working tree | Phase 2 changes staged/committed locally                         |
| Remote       | **None** (`git remote -v` empty)                                 |
| Push         | **Not performed**                                                |

## 20. Known Issues

1. Docker init SQL for `agentlint_test` only runs on **first** volume creation; existing volumes need a one-time `CREATE DATABASE agentlint_test` (integration tests also attempt create via admin URL).
2. `format:check` was newly enforced; Prettier reformatted some pre-existing docs including archived PRD copy — content intent unchanged.
3. Redis remains required for API `/ready` (Phase 1 contract); not used for idempotency locks yet.

## 21. Deviations from PRD

None material. Schema includes PRD-required columns plus practical additions (`engine_version`, `error_code`, `updated_at` on several tables) that support later phases without changing product semantics.

## 22. Blockers and Uncertainties

None blocking Phase 2 acceptance.

Open for later phases:

- Exact production retention job design
- Redis idempotency lock interaction with DB unique constraint
- Whether free-preview audits share the same payment_events `not_required` path exclusively

## 23. Remaining Work

- Phase 3: Target safety guard (SSRF)
- Phase 4: Deterministic audit engine
- Phase 5: DeepSeek enrichment execution
- Phase 6: Web product / public reports UI
- Phase 7: x402 payment routes
- Automated retention workers
- Production backup/restore runbooks

## 24. Recommended Next Phase

**Phase 3: Target Safety Guard** — database contracts are in place; next blocking step for safe scanning is SSRF/target validation before any outbound audit traffic.

---

# Phase 2 Final Hardening Patch

## Patch status

| Field           | Value                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------- |
| **Status**      | Completed                                                                                    |
| **Date**        | 2026-07-12                                                                                   |
| **Base commit** | `a3cc8dc` / report note `ab09cea`                                                            |
| **Scope**       | Fail-closed Drizzle config, payment 1:N docs/relations, production hash-secret policy, tests |
| **Phase 3**     | **Not started**                                                                              |

## 1. Drizzle fail-closed configuration

- Removed silent fallback `postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint` from `packages/database/drizzle.config.ts`.
- Config calls `loadRootEnvFile()` from `@agentlint/config` (hosting/shell env still wins).
- Missing `DATABASE_URL` throws a clear error; URL is never logged.
- Shared helper `requireDatabaseUrl` used by `db:migrate` (and unit-tested).
- `pnpm db:generate` / `db:migrate` / `db:seed` / `db:studio` continue to work when `.env` or env provides `DATABASE_URL`.

## 2. Payment event cardinality

- Documented and modeled as **Audit 1 → N Payment Events** (`AUDITS ||--o{ PAYMENT_EVENTS : has`).
- Drizzle `relations.ts` defines `paymentEvents: many(paymentEvents)`.
- Integration test: multiple payment events per audit + duplicate `payment_reference_hash` rejected.
- No x402/payment routes implemented.

## 3. Production hash-secret policy

- `assertPersistenceHashSecret` in `@agentlint/config`:
  - **Production:** required, ≥32 characters, rejects placeholders and development-only values.
  - **Development:** required non-empty; explicit local secret from `.env.example` allowed; safe warning without printing secret.
  - **Test:** required explicit test secret; weak placeholders rejected.
- Secrets are **not** randomly generated per startup.
- `loadApiEnv` always validates and returns a non-optional `PERSISTENCE_HASH_SECRET`.
- `/ready` config checks include hash-secret validity (detail only: configured / invalid_or_missing).
- Docs/README/`.env.example` status: **Required in production and whenever sensitive persistence hashing is used.**

## 4. Schema verification (implementation audit)

| Check                                           | Result                                   |
| ----------------------------------------------- | ---------------------------------------- |
| `audits.idempotency_key_hash` partial unique    | Present in schema + migration            |
| `reports.audit_id` unique                       | Present                                  |
| `reports.public_slug` unique                    | Present                                  |
| `payment_reference_hash` partial unique         | Present                                  |
| Score 0–100 check                               | Present                                  |
| Non-negative duration/bytes/penalty/tokens/cost | Present                                  |
| FK delete policy vs ADR-004                     | Present (payment RESTRICT, etc.)         |
| Payment amount numeric (not JS float)           | `numeric(36,18)` + string at boundary    |
| Report JSON general update                      | **Not exposed** (visibility-only update) |
| Raw tokens stored                               | **No** (hashes only)                     |

No destructive migration required for this patch (relations/docs/config only; no table drops).

## 5. Tests added/updated

| Suite                               | Coverage                                            |
| ----------------------------------- | --------------------------------------------------- |
| `require-database-url.unit.test.ts` | Fail-closed missing `DATABASE_URL`                  |
| `persistence-hash-secret.test.ts`   | Prod/dev/test secret rules                          |
| `env.test.ts`                       | Production missing/placeholder secret; local/dev OK |
| `hashing.unit.test.ts`              | Align with production min length                    |
| `persistence.integration.test.ts`   | Multi payment events + duplicate reference hash     |
| `app.integration.test.ts`           | Supplies test `PERSISTENCE_HASH_SECRET`             |

## 6. Files changed (hardening)

| File                                                            | Change                                         |
| --------------------------------------------------------------- | ---------------------------------------------- |
| `packages/database/drizzle.config.ts`                           | Fail-closed `DATABASE_URL` + `loadRootEnvFile` |
| `packages/database/src/utils/require-database-url.ts`           | Shared fail-closed helper                      |
| `packages/database/src/utils/require-database-url.unit.test.ts` | Unit tests                                     |
| `packages/database/src/migrate.ts`                              | Uses `requireDatabaseUrl`                      |
| `packages/database/src/seed.ts`                                 | Requires env secret (no silent default string) |
| `packages/database/src/schema/relations.ts`                     | Explicit 1:N payment relations                 |
| `packages/database/src/schema/payment-events.ts`                | Cardinality comments                           |
| `packages/database/src/schema/index.ts`                         | Export relations                               |
| `packages/database/src/utils/hashing.ts`                        | Delegates to config secret policy              |
| `packages/database/src/persistence.integration.test.ts`         | Multi-payment tests                            |
| `packages/config/src/persistence-hash-secret.ts`                | Secret policy module                           |
| `packages/config/src/persistence-hash-secret.test.ts`           | Unit tests                                     |
| `packages/config/src/env.ts`                                    | Enforce secret on load; ready checks           |
| `packages/config/src/env.test.ts`                               | Production/dev/test cases                      |
| `packages/config/src/index.ts`                                  | Exports                                        |
| `apps/api/src/app.integration.test.ts`                          | Test secret                                    |
| `docs/DATABASE.md`                                              | ERD 1:N, secret policy, drizzle fail-closed    |
| `docs/ADR-004-delete-and-retention-policy.md`                   | Payment 1:N note                               |
| `.env.example`                                                  | Required-in-production wording                 |
| `README.md`                                                     | Env table status                               |
| `reports/PHASE_2_REPORT.md`                                     | This hardening section                         |

## 7. Exact command results (hardening validation)

| Command                 | Exit Code | Result                                                        |
| ----------------------- | --------: | ------------------------------------------------------------- |
| `pnpm db:generate`      |         0 | Fail-closed config loads; no schema changes                   |
| `pnpm db:migrate`       |         0 | Already applied; no destructive migration                     |
| `pnpm db:seed` ×2       |         0 | Idempotent skip (marker found) both runs                      |
| `pnpm lint`             |         0 | Pass                                                          |
| `pnpm typecheck`        |         0 | Pass                                                          |
| `pnpm test`             |         0 | Pass (database 32; config 24; shared 13; api 4; …)            |
| `pnpm test:unit`        |         0 | Database unit 21; config 24                                   |
| `pnpm test:integration` |         0 | Database integration 11                                       |
| `pnpm test:public-copy` |         0 | PASS                                                          |
| `pnpm format:check`     |         0 | Pass                                                          |
| `pnpm build`            |         0 | Pass                                                          |
| Docker Postgres/Redis   |   healthy | Up                                                            |
| `GET /health`           |  HTTP 200 | `status: ok`                                                  |
| `GET /ready`            |  HTTP 200 | `status: ready` (postgres + redis + config incl. hash secret) |
| Git remote / push       |       n/a | **None** / **not performed**                                  |
| Phase 3 work            |       n/a | **Not started**                                               |
