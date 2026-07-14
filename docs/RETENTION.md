# Retention (Phase 8)

Bounded, operator-driven retention with dry-run first.

## Defaults

| Data                  | Default window | Notes                                          |
| --------------------- | -------------- | ---------------------------------------------- |
| Terminal audits       | 90 days        | completed / failed / rejected / timed_out only |
| Usage events          | 90 days        |                                                |
| Operator events       | 180 days       |                                                |
| Batch limit per apply | 100 rows/table | Hard cap 500                                   |

## Never deleted by retention job

- Non-terminal audits
- Payment intents / payment_events (financial history)
- Audits still referenced by any payment_intent or payment_event
- Active operator control singleton row

## API

```http
POST /internal/v1/operations/retention/dry-run
POST /internal/v1/operations/retention/apply
```

Dry-run writes an operator event with `result=dry_run` and **deletes nothing**.

Apply is bounded and logs `retention_applied` with counts only (no raw URLs).

## ADR

Aligns with `docs/ADR-004-delete-and-retention-policy.md`. Payment ledger remains RESTRICT; retention skips audits with payment linkage.
