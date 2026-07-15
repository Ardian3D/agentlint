# Backup and Restore Runbook (Phase 9)

**Status:** Planning  
**Scope:** PostgreSQL (durable) + Redis (ephemeral expectations)

---

## 1. What must be backed up

| Data                                            | Store          | Backup required?     |
| ----------------------------------------------- | -------------- | -------------------- |
| Audits, reports (`report_json`), findings       | Postgres       | **Yes**              |
| Payment intents / events                        | Postgres       | **Yes** (ledger)     |
| Operational controls, denylist, operator events | Postgres       | **Yes**              |
| AI enrichment metadata                          | Postgres       | Yes                  |
| Job queue / leases / rate limits / heartbeats   | Redis          | No (rebuildable)     |
| Secrets                                         | Secret manager | Versioned outside DB |

---

## 2. PostgreSQL backup strategy

### Continuous / managed

Prefer provider automated backups (Neon/RDS/etc.):

- Point-in-time recovery (PITR) if available
- Daily full snapshot minimum
- Retention ≥ 7 days for MVP; longer if payment disputes possible

### Manual logical backup (before migrations)

```bash
# Example — adjust connection from secret store; never print password in CI logs
pg_dump "$DATABASE_URL" --format=custom --file="agentlint-pre-migrate-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Store dump in encrypted object storage with restricted IAM.

### Before every production migration

1. Take logical or snapshot backup
2. Record migration journal target
3. Run `pnpm db:migrate`
4. Verify API `/ready`
5. Keep backup until N successful deploys (recommend ≥ 7 days)

---

## 3. PostgreSQL restore procedure

### Full restore (disaster)

1. Pause traffic (API scale to 0 or intake freeze + LB drain).
2. Provision empty database or restore over standby.
3. Restore snapshot or:

```bash
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" agentlint-backup.dump
```

4. Confirm migration table / schema matches intended app version.
5. Deploy matching API/web versions.
6. Smoke tests.
7. Re-enable traffic.

### Partial / single-table

Avoid unless expert-led. Prefer PITR + forward fix jobs.

### Never

- Restore production over staging without scrubbing secrets/tokens if shared
- Delete payment rows to “fix” audits
- Run retention apply as a substitute for backup

---

## 4. Redis expectations

| Concern            | Policy                                                                            |
| ------------------ | --------------------------------------------------------------------------------- |
| Persistence        | Optional AOF/RDB for smoother restarts; **not** source of truth                   |
| Key namespace      | Application uses prefixed keys (`agentlint:…`, rate-limit namespaces)             |
| Data loss          | Pending audits re-enqueued by orphan recovery after `AUDIT_QUEUE_ORPHAN_GRACE_MS` |
| Rate limits        | Reset on flush (abuse window restarts)                                            |
| Heartbeats         | Repopulate when workers restart                                                   |
| Concurrency leases | Expire by TTL                                                                     |

### Redis restore

Usually **not** restored from backup. Restart empty Redis and let API workers rebuild operational state.

---

## 5. Connection pool limits

| Variable            | Default | Guidance                                                              |
| ------------------- | ------- | --------------------------------------------------------------------- |
| `DATABASE_POOL_MAX` | 10      | Keep low per API replica; total pools × replicas < PG max_connections |
| Idle timeout        | 10s     |                                                                       |
| Connection timeout  | 5s      | Fail readiness if unreachable                                         |

---

## 6. Queue recovery behavior (post-restore)

1. API starts workers.
2. Lease reclaim processes stale claims.
3. Orphan recovery re-enqueues DB-pending audits older than grace.
4. Payment reconciliation continues for settlement_pending / settled-without-audit.
5. Operators check heartbeats via protected status (or Redis keys on private network).

---

## 7. Retention vs backup

- Retention deletes/anonymizes **eligible terminal** free data only after confirm.
- Backup remains the recovery path for operator mistakes.
- Schedule retention **after** backup windows, never instead of backups.

---

## 8. Verification after restore

- [ ] `/health` and `/ready`
- [ ] Sample public report handle (if restored)
- [ ] Controls open/paused as intended
- [ ] No secret values in logs
- [ ] Worker heartbeats fresh
- [ ] Smoke checklist subset
