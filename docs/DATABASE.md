# AgentLint Database Documentation

- **Package:** `@agentlint/database`
- **ORM:** Drizzle ORM + Drizzle Kit
- **Engine:** PostgreSQL 16
- **PRD:** v1.1 §22, Phase 2

## Data architecture

AgentLint persists audit targets, audit attempts, sample run metadata, findings, immutable report snapshots, payment event stubs, AI enrichment metadata, ownership challenges, and usage events.

### Phase 6 queue note

Public audit jobs are stored in **Redis** (pending/processing/outbox/dead lists + lease keys), not PostgreSQL.
Job payloads contain **safe identifiers only** (`auditId`, attempt, timestamps) — never request URLs or query strings.
Workers load the sampling URL from `audit_targets.normalized_url` (path-only, no credentials/query).

### Phase 7 payment intents (`0004_payment_intents` + `0005_payment_security_closure`)

Paid ASP audits (`POST /asp/v1/audit`) create a **`payment_intents`** row **before** the audit exists.
Settlement unlocks audit creation; only then may `public_handle` (and optionally `audit_id`) be attached.
`payment_events` remains the post-audit ledger when a real audit UUID is known.

| Column                                     | Notes                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| `requirement_id`                           | Server-generated opaque id (**unique**)                                  |
| `amount_base_units`                        | Integer digit string CHECK `^[0-9]+$` (never float / JS number)          |
| `authorization_fingerprint`                | **Unique** when set (replay guard)                                       |
| `settlement_tx_hash`                       | **Unique** when set                                                      |
| `idempotency_key_hash`                     | **Unique** when set (one intent per paid-operation key)                  |
| `request_fingerprint`                      | Compared on all paid retries                                             |
| `request_snapshot`                         | Safe targetUrl/name/description for recovery (no secrets)                |
| `owner_token` / `owner_phase` / expires    | Fencing claim for multi-worker verify/settle/reconcile/recovery          |
| `reconcile_attempts` / `last_reconcile_at` | Settlement reconciliation worker                                         |
| `status`                                   | CHECK allow-list incl. `manual_review`; only **`settled`** unlocks       |
| `audit_id`                                 | FK → `audits` ON DELETE restrict; set **with** `public_handle` on attach |
| `public_handle`                            | Opaque audit handle attached after settled unlock                        |
| `safe_error_code`                          | Safe code only; **cleared** on terminal `settled` success                |
| Raw signed payloads / facilitator secrets  | **Never stored**                                                         |

**DB-enforced:** unique requirement / auth fp / settlement tx / idempotency hash; amount digits; status allow-list; audit FK.

**App-level (not full DB CHECK):** transition graph in `state-machine.ts`; `public_handle` ↔ `audit_id` same-audit consistency after attach (CAS/idempotent; different audit must not replace); request fingerprint equality on retries (status set may evolve without destructive migration).

**Attachment consistency (Phase 7 restoration closure):**

- Live ASP path passes internal `auditId` + `publicHandle` into `attachAudit` together (UUID never on public wire).
- Recovery repairs: `settled` + handle + null `audit_id` by resolving audit by handle.
- Bounded local repair CLI: `pnpm --filter @agentlint/payments repair:settled-attachments` (counts/prefixes only; no destructive migration).

Latest migrations: `0004_payment_intents`, `0005_payment_security_closure`, `0006_operations_controls`.

### Phase 8 operational tables (`0006_operations_controls`)

| Table                  | Purpose                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `operational_controls` | Singleton (`id=1`) kill switches + CAS `version`; no operator tokens                  |
| `target_denylist`      | Deterministic host/origin rules (`exact_hostname`, `hostname_suffix`, `exact_origin`) |
| `operator_events`      | Append-only operator audit log (no secrets, no raw payment headers)                   |

Runtime controls are **DB-authoritative** across API instances and restarts.

```mermaid
erDiagram
    AUDIT_TARGETS ||--o{ AUDITS : has
    AUDITS ||--o{ AUDIT_RUNS : contains
    AUDITS ||--o{ FINDINGS : produces
    AUDITS ||--|| REPORTS : generates
    AUDITS ||--o{ PAYMENT_EVENTS : has
    AUDITS ||--o{ USAGE_EVENTS : emits
    AUDIT_TARGETS ||--o{ OWNERSHIP_CHALLENGES : verifies
    AUDITS ||--o| AI_ENRICHMENTS : enriched_by

    AUDIT_TARGETS {
      uuid id PK
      text normalized_url
      text hostname
      text target_hash
      boolean ownership_verified
      timestamptz created_at
      timestamptz updated_at
    }

    AUDITS {
      uuid id PK
      uuid target_id FK
      text public_handle
      text source
      text status
      text audit_mode
      text score_version
      text engine_version
      int overall_score
      text grade
      text request_fingerprint
      text idempotency_key_hash
      jsonb input_snapshot
      jsonb score_breakdown
      jsonb limitations
      text error_code
      timestamptz started_at
      timestamptz completed_at
      timestamptz created_at
      timestamptz updated_at
    }

    AUDIT_RUNS {
      uuid id PK
      uuid audit_id FK
      int sample_index
      int status_code
      text content_type
      int response_bytes
      int dns_ms
      int ttfb_ms
      int total_ms
      jsonb response_shape
      jsonb redirect_chain
      text error_code
      timestamptz created_at
    }

    FINDINGS {
      uuid id PK
      uuid audit_id FK
      text finding_key
      text check_id
      text severity
      text category
      text title
      text summary
      jsonb evidence
      text remediation
      int penalty
      text confidence
      text source
      jsonb references
      timestamptz created_at
    }

    REPORTS {
      uuid id PK
      uuid audit_id FK
      text public_slug
      text visibility
      text badge_token_hash
      jsonb report_json
      timestamptz published_at
      timestamptz created_at
      timestamptz updated_at
    }

    PAYMENT_EVENTS {
      uuid id PK
      uuid audit_id FK
      text provider
      text network
      text asset
      numeric amount
      text recipient
      text payment_reference_hash
      text settlement_tx_hash
      text status
      timestamptz verified_at
      timestamptz settled_at
      timestamptz created_at
      timestamptz updated_at
    }

    AI_ENRICHMENTS {
      uuid id PK
      uuid audit_id FK
      text provider
      text model
      text status
      int input_tokens
      int output_tokens
      numeric estimated_cost_usd
      jsonb validated_output
      text error_code
      timestamptz created_at
    }

    OWNERSHIP_CHALLENGES {
      uuid id PK
      uuid target_id FK
      text method
      text token_hash
      text status
      timestamptz expires_at
      timestamptz verified_at
      timestamptz created_at
    }

    USAGE_EVENTS {
      uuid id PK
      uuid audit_id FK
      text event_name
      jsonb properties
      timestamptz created_at
    }
```

## Table purpose

| Table                  | Purpose                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| `audit_targets`        | Normalized target identity (no credentials)                      |
| `audits`               | One row per audit attempt; re-audits append                      |
| `audit_runs`           | Sample request **metadata only** (zero-based `sample_index`)     |
| `findings`             | Stable `finding_key` per audit                                   |
| `reports`              | One finalized immutable JSON snapshot per audit                  |
| `payment_events`       | Payment ledger history (**Audit 1 → N** events; post-settlement) |
| `payment_intents`      | Phase 7 x402 intents / resource bindings (pre-audit; CAS status) |
| `ai_enrichments`       | One enrichment metadata row per audit (MVP); optional AI only    |
| `ownership_challenges` | Future ownership verification tokens (hashed)                    |
| `usage_events`         | Bounded product analytics events                                 |

## Enums

Defined as PostgreSQL enums and mirrored in `@agentlint/shared`:

- `audit_source`: `web`, `okx_a2mcp`, `internal`
- `audit_status`: `pending`, `running`, `completed`, `failed`, `rejected`, `timed_out`
- `audit_mode`: `passive_public`, `verified_active` (mode exists; active execution not implemented)
- `report_visibility`: `private`, `unlisted` (default), `public`
- `severity`, `finding_category`, `finding_source`, `confidence`
- `payment_status`, `ai_enrichment_status`
- `ownership_challenge_status`, `ownership_challenge_method`
- `grade`: `A`–`F` (no `E`)

## JSONB contracts

Validated with Zod in `@agentlint/shared` **before** persistence:

| Column                            | Schema                                                           |
| --------------------------------- | ---------------------------------------------------------------- |
| `audits.input_snapshot`           | `auditInputSnapshotSchema`                                       |
| `audits.score_breakdown`          | `scoreBreakdownSchema`                                           |
| `audits.limitations`              | `auditLimitationsSchema`                                         |
| `findings.evidence`               | `findingEvidenceSchema` (requires `redacted`)                    |
| `reports.report_json`             | `reportJsonSnapshotSchema` (`report-v1`)                         |
| `ai_enrichments.validated_output` | `aiValidatedOutputSchema` (`ai-enrichment-v1`, Phase 5 strict)   |
| `usage_events.properties`         | `usageEventPropertiesSchema` (bounded keys; forbids secrets/IPs) |
| `audit_runs.response_shape`       | `responseShapeSchema`                                            |
| `audit_runs.redirect_chain`       | `redirectChainSchema` (no credentials)                           |

## Indexes and constraints

Primary indexes: `target_hash`, `hostname`, `audits.target_id/status/created_at/request_fingerprint/idempotency_key_hash`, `audit_runs.audit_id`, `findings.audit_id/severity`, `reports.public_slug`, payment reference/settlement hashes, `usage_events.event_name`, `ownership_challenges.expires_at`.

Check constraints enforce score 0–100, non-negative durations/bytes/penalty/tokens/cost, and `completed_at >= started_at` when both set.

Unique: `audit_targets.target_hash`, partial unique `audits.idempotency_key_hash`, `(audit_id, sample_index)`, `(audit_id, finding_key)`, `reports.audit_id`, `reports.public_slug`, partial unique payment reference hash, one AI enrichment per audit.

## Delete policy

See `docs/ADR-004-delete-and-retention-policy.md`.

Summary: cascade audit children (runs, findings, reports, AI); set-null usage events; **restrict** payment events and target→audit. No production hard-delete APIs in Phase 2.

## Transaction boundaries

Use transactions for:

- Idempotent audit creation race handling (unique index + re-read)
- Seed fixture load
- Report finalization (`ReportPersistenceService`)
- Multi-table completed result inserts (future orchestrator)

Do **not** call external services (HTTP targets, DeepSeek, payment facilitators) inside DB transactions.

## AI enrichment (Phase 5)

Table `ai_enrichments` (Phase 2 base + Phase 5 closure lease columns).

Migration: `0001_ai_enrichment_lease.sql` (forward-only) adds claim lease columns.

| Column                                                  | Notes                                                                                                                |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `audit_id`                                              | Unique — exactly one enrichment row per audit (MVP)                                                                  |
| `provider` / `model`                                    | Metadata only                                                                                                        |
| `status`                                                | `pending` \| `completed` \| `failed` \| `skipped` (no `running` enum; service uses `pending` as claimed/in-progress) |
| `validated_output`                                      | Strict `ai-enrichment-v1` JSON only — never raw model text                                                           |
| `error_code`                                            | Safe codes only (`AI_*`)                                                                                             |
| `input_tokens` / `output_tokens` / `estimated_cost_usd` | Nullable; cost null when pricing unknown                                                                             |
| `claimed_at`                                            | When a worker claimed the pending row                                                                                |
| `lease_expires_at`                                      | Claim lease expiry; stale pending may be reclaimed                                                                   |
| `attempt_count`                                         | Incremented on each successful claim (create / reclaim / force-retry)                                                |
| `updated_at`                                            | Bumped on claim and terminal status writes                                                                           |

Migrations: `0001_ai_enrichment_lease.sql`, `0002_ai_enrichment_attempt_updated.sql` (forward-only).

**Atomic claim:** `AiEnrichmentRepository.claimForEnrichment()` returns `{ claimed: boolean, record, reason }`. Only `claimed: true` may call the AI provider. Paths: insert pending with lease, reclaim stale pending (lease null/expired), force-retry CAS `failed|skipped → pending`. Default lease: 120s. Terminal status clears lease columns. Claim does not hold a DB transaction across the provider HTTP call.

**Production input:** `AiEnrichmentService.enrich({ auditId, forceRetry? })` loads the immutable `reports.report_json` from the database. Caller-supplied report snapshots are never accepted on the production path.

**Never store:** raw prompts, raw provider envelopes, API keys, target bodies, or stack traces.

AI enrichment must not update `audits`, `findings`, or `reports.report_json`. Public report composition (Phase 6) merges deterministic snapshot + optional enrichment at read time.

Integration tests use isolated databases so parallel package suites do not deadlock on shared TRUNCATE:

| Database             | Consumer                                      |
| -------------------- | --------------------------------------------- |
| `agentlint_test`     | `@agentlint/database` persistence integration |
| `agentlint_ai_test`  | `@agentlint/ai-enrichment` integration        |
| `agentlint_api_test` | `apps/api` public audit integration           |

Created by `docker/postgres/init-test-db.sql` (first volume init) or helper scripts such as `packages/database/scripts/ensure-api-test-db.mjs`.

## Public handle (Phase 6)

Migration: `0003_audit_public_handle.sql` (forward-only).

| Column / index              | Notes                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `audits.public_handle`      | Opaque URL-safe token (128-bit randomness at create; backfilled for existing rows) |
| `audits_public_handle_uidx` | Unique index — status and report public routes resolve by handle only              |

Rules:

- Generated at audit **prepare** time (before network execution) so status URLs work immediately.
- Not sequential; not derived from audit UUID; not the same as ownership/payment/idempotency tokens.
- Report `public_slug` is aligned to the same handle on finalize for share-link consistency.
- Default report visibility remains `unlisted`. Private reports return 404 on public routes.
- Logs may include a short handle **prefix** only — never the full token.

Public read model composes `reports.report_json` + optional `ai_enrichments` at read time without writing to either store.

## Idempotency strategy

1. Hash raw `Idempotency-Key` with HMAC-SHA256 (`PERSISTENCE_HASH_SECRET`) → `idempotency_key_hash`.
2. Store request fingerprint (SHA-256 of canonical request shape).
3. Same key + same fingerprint → return existing audit.
4. Same key + different fingerprint → `IDEMPOTENCY_CONFLICT`.
5. Race: unique partial index + conflict re-read.

Redis locks are **not** implemented in Phase 2.

## Hashing strategy

| Use                                                              | Algorithm                                  |
| ---------------------------------------------------------------- | ------------------------------------------ |
| Target hash / request fingerprint                                | SHA-256 of versioned normalized input      |
| Idempotency key, badge token, ownership token, payment reference | HMAC-SHA256 with `PERSISTENCE_HASH_SECRET` |
| Public slug / public handle / raw tokens                         | `crypto.randomBytes` (base64url, ≥128-bit) |

Never log raw inputs while hashing. Never store raw keys/tokens/payment proofs.

### `PERSISTENCE_HASH_SECRET` policy

| Environment     | Rule                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Production**  | **Required.** Minimum 32 characters. Placeholders and development-only values rejected. Startup fails if invalid. |
| **Development** | Required and must not be empty. Explicit local secret from `.env.example` is allowed (not valid for production).  |
| **Test**        | Required explicit test-only secret. Weak placeholders rejected.                                                   |

Required in production and whenever sensitive persistence hashing is used. Secrets are **not** auto-generated at process startup (must be stable across restarts).

### Drizzle Kit fail-closed config

`packages/database/drizzle.config.ts` loads the repository-root `.env` via `@agentlint/config` (`loadRootEnvFile`) and **requires** `DATABASE_URL`. There is no hard-coded connection string fallback. Hosting/shell environment variables still take priority over `.env`.

## Public slug strategy

- ≥ 128 bits entropy (`randomBytes(16)` → base64url)
- Not equal to audit UUID
- Badge management token ≥ 192 bits; returned once; only hash stored

## Migration workflow

```bash
pnpm db:generate   # drizzle-kit generate → packages/database/migrations
pnpm db:migrate    # apply via drizzle migrator
pnpm db:seed       # idempotent development fixture
pnpm db:studio     # local GUI (dev only)
```

- Migrations are committed to Git.
- Do **not** use schema push as production workflow.
- Forward-only migrations preferred; no DROP DATABASE / volume wipe as routine.
- Rollback philosophy: restore from backup + redeploy previous app; write reverse data jobs only when required.

## Development database setup

```bash
docker compose up -d
cp .env.example .env   # once
pnpm db:migrate
pnpm db:seed
```

Default local DB: `postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint`  
Test DB: `postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_test`

## Test database safety

Integration tests require `TEST_DATABASE_URL` pointing at a database whose name is `agentlint_test` or contains `test`. Guards reject:

- Non-test `NODE_ENV` for destructive setup
- Production-like hosts
- URL identical to production `DATABASE_URL` host+db
- Non-local hosts outside the allowlist

## Privacy rules

- No full response bodies
- No raw API keys, bearer tokens, payment proofs, ownership/badge tokens, idempotency keys
- No URLs with embedded credentials
- Evidence items require `redacted: boolean`
- Database URLs never logged in errors

## Not implemented yet (later phases)

- SSRF target guard / network resolution
- Audit scanner and scoring engine execution
- DeepSeek API calls
- x402 middleware and payment routes
- Redis idempotency locks
- Auth system, public badge HTTP endpoint, scheduled monitoring
- Automated retention purge workers

## Repository layout

```text
packages/database/
  src/schema/          Drizzle tables + enums
  src/repositories/    Injectable repositories
  src/services/        Report finalization + re-audit comparison
  src/utils/           Hashing, slugs, redaction, error mapping
  src/migrate.ts       Migration runner
  src/seed.ts          Dev fixture seed
  migrations/          Committed SQL migrations
```
