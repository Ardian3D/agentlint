# Retention (Phase 8)

Bounded, operator-driven retention with dry-run first.

## Policy defaults

| Data              | Default    |
| ----------------- | ---------- |
| Terminal audits   | 90 days    |
| Usage events      | 90 days    |
| Operator events   | 180 days   |
| Batch limit       | 100        |
| Hard cap          | 500        |
| Max apply runtime | 30 seconds |

## Never deleted by retention job

- pending / running audits
- payment-linked audits
- payment intents
- payment events
- settled-unattached payment operations
- operational_controls
- target_denylist rules
- data needed for active recovery beyond disposable terminal free audits

## API

```
POST /internal/v1/operations/retention/dry-run
POST /internal/v1/operations/retention/apply
```

### Apply confirmation

```json
{ "confirm": "APPLY_RETENTION" }
```

Missing/invalid confirmation → **400** `CONFIRMATION_REQUIRED`.

### Safety

- Dry-run mutates no business rows (may append operator event)
- Apply uses Postgres **advisory lock** (single-run authority)
- Oldest eligible rows first
- Transaction per table batch
- Bounded batch + hard cap + max runtime
- Operator event records **counts only** (no raw deleted records)

Aligns with `docs/ADR-004-delete-and-retention-policy.md`. Payment ledger remains RESTRICT; retention skips audits with payment linkage.

## Manual

Only run apply against disposable/fixture data during validation. Never apply against production without backup + dry-run review.
