# Analytics (Phase 8)

Operational analytics only — aggregate, privacy-conscious, no public ranking or target directory.

## Sources

- `audits` status counts and durations (where completed timestamps exist)
- `payment_intents` funnel by status
- `ai_enrichments` status + token sums + **known** estimated cost only
- `usage_events` (24h volume)
- `operator_events` (24h volume)
- Redis queue depths (pending / processing / dead / outbox)

## Metrics endpoint

Protected: `GET /internal/v1/operations/metrics`

- JSON default
- `?format=prometheus` text exposition

### Allowed labels

status, safe error code class, route class, audit category, payment state, worker type, queue name, control name

### Forbidden

target URLs, public handles, audit UUIDs, wallet addresses, transaction hashes, payment payloads, raw errors, hostname labels, requirementId, requestId as metric labels

## AI cost and cost per audit

Protected:

- `GET /internal/v1/operations/economics` — includes `estimatedCostUsdTotal` and **`estimatedCostUsdPerCompletedAudit`** when known (null when unknown)
- `GET /internal/v1/operations/audit-costs` — bounded per-audit AI tokens + estimated cost (nullable) with hashed `operationRef`

`estimated_cost_usd` is only summed when present and finite. Never fabricate cost when pricing env is unset. Never invent FX, profit, gas, or facilitator fees.

Payment amount groups are labeled **TESTNET ONLY** — not fiat revenue.

## Reports / privacy

- Report views and status polls may be counted in rate-limit / usage aggregates only when already captured safely
- No visitor identity profiling
- No raw IP in analytics storage
