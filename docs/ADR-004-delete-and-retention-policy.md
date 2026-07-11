# ADR-004: Delete Policy and Retention for Persistence

- **Status:** Accepted
- **Date:** 2026-07-12
- **PRD reference:** Sections 22.2–22.3, Phase 2
- **Deciders:** Product architecture (PRD v1.1)

## Context

AgentLint stores audits, findings, reports, payment metadata, AI enrichment metadata, and usage events. Hard deletes can erase financial history, break re-audit comparisons, and complicate support. MVP product operations should prefer retention and status over destructive deletes.

## Decision

### Foreign key delete actions

| Parent          | Child                  | ON DELETE                                                        |
| --------------- | ---------------------- | ---------------------------------------------------------------- |
| `audit_targets` | `audits`               | **RESTRICT**                                                     |
| `audit_targets` | `ownership_challenges` | **CASCADE**                                                      |
| `audits`        | `audit_runs`           | **CASCADE**                                                      |
| `audits`        | `findings`             | **CASCADE**                                                      |
| `audits`        | `reports`              | **CASCADE**                                                      |
| `audits`        | `ai_enrichments`       | **CASCADE**                                                      |
| `audits`        | `usage_events`         | **SET NULL**                                                     |
| `audits`        | `payment_events`       | **RESTRICT** (Audit **1 → N** payment events; financial history) |

### Payment event cardinality

`payment_events` is a **ledger of payment lifecycle rows** for an audit (pending, verified, settled, failed, not_required, refunded). An audit may have **zero or many** payment events. This is **not** a 1:1 relation.

### Product repository policy

- Repositories **do not** expose hard-delete of audits as a public production service.
- Test cleanup may truncate or delete only inside a guarded test database (`agentlint_test` / `*_test`).
- Re-audits always insert new `audits` rows; they never overwrite prior audits or finalized `report_json`.
- Finalized report content is immutable; visibility is the only metadata update path for reports.

### Retention (configurable defaults)

| Data                             | Default                                        |
| -------------------------------- | ---------------------------------------------- |
| Audit metadata                   | 90 days (operator-configurable)                |
| Public reports                   | Retained until operator action                 |
| Evidence snippets                | 30 days                                        |
| Payment references (hashes only) | Operational retention; raw proofs never stored |
| Usage events                     | Operational retention                          |

Automated purge jobs are **not** implemented in Phase 2.

## Consequences

- Accidental audit deletion cannot cascade-remove payment ledger rows.
- Target rows remain until explicitly removed by operators/tools (not MVP UI).
- Future retention workers can soft-expire or archive without changing FK topology.
