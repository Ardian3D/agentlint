# Rollback Runbook (Phase 9)

**Status:** Planning  
**Companion:** `docs/DEPLOYMENT.md`, `docs/BACKUP_RESTORE.md`

---

## 1. Rollback triggers

Roll back or freeze traffic when any of the following occur:

| Trigger                                    | Severity | Immediate action                                                 |
| ------------------------------------------ | -------- | ---------------------------------------------------------------- |
| `/ready` fails after deploy                | Critical | Remove API from LB; investigate deps                             |
| SSRF protections fail smoke                | Critical | Disable free intake (`acceptNewFreeAudits=false`); roll back API |
| Secret leakage in logs/UI                  | Critical | Rotate secrets; take API offline if needed                       |
| Payment double-settle or wrong amount      | Critical | Pause paid intake; do not roll DB blindly                        |
| Public-copy scan fails on release artifact | High     | Block launch; fix copy                                           |
| Web cannot reach API (CORS/CSP)            | High     | Fix env or roll web                                              |
| Queue stuck / all workers stale            | High     | Restart API workers; check Redis                                 |
| Migration failed mid-apply                 | Critical | Stop deploys; restore from pre-migrate backup if partial         |

---

## 2. Application rollback (preferred)

### Web

1. Redeploy previous known-good web build/commit on the web host.
2. Keep `NEXT_PUBLIC_API_BASE_URL` compatible with the API still serving traffic.
3. Verify `/api/health` and a public page load.

### API (+ workers)

1. Redeploy previous known-good API image/commit.
2. Env vars remain; do not swap to old secrets unless rotation requires it.
3. Verify `/health`, `/ready`, worker heartbeats in Redis.
4. Job leases reclaim automatically after lease expiry.

### Order when both need rollback

```text
1. Freeze paid intake (operator control) if payments affected
2. Roll API to previous version
3. Roll web to previous version
4. Smoke tests
5. Re-enable intake
```

---

## 3. Feature-flag / control freeze (often faster than redeploy)

DB-backed controls (no code deploy):

| Control                                                    | Effect                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------- |
| `acceptNewFreeAudits=false`                                | Stop free creates                                       |
| `acceptNewPaidAudits=false` / `paymentIntakeEnabled=false` | Stop new paid challenges                                |
| `executeQueuedAudits=false`                                | Pause outbound target HTTP                              |
| `aiEnrichmentEnabled=false`                                | Stop new AI calls                                       |
| Env `X402_ENABLED=false`                                   | Requires redeploy/restart to fully disable paid surface |

Prefer control freeze for incident containment while keeping report **reads** available.

---

## 4. Database rollback limitations

- Migrations are **forward-only** (Drizzle).
- There is **no** automatic down migration for production.
- If a migration partially applied:
  1. Stop API writers
  2. Restore from **pre-migration** backup (`docs/BACKUP_RESTORE.md`)
  3. Re-deploy API version matching restored schema
- Never drop payment ledger tables to “fix” an incident.
- Data fixes should be **explicit, reviewed SQL jobs**, not ad-hoc production drops.

---

## 5. Redis rollback

- Redis is not the system of record for audits/payments.
- Flushing Redis is last resort: causes temporary rate-limit reset and queue loss; orphan recovery re-enqueues pending audits after grace.
- Prefer restart Redis / failover over flush.

---

## 6. Previous-version restoration procedure

1. Identify last good git SHA (tag or Phase 8/9 report).
2. Confirm schema compatibility: if current DB has newer migrations, **do not** run older API that expects missing columns without restore.
3. If schema advanced: either (a) keep DB and only roll app if backward-compatible, or (b) restore DB + app together.
4. Redeploy.
5. Run smoke checklist.
6. Document incident in operator notes (no secrets).

---

## 7. Communication

- Public status: avoid speculative root cause; no internal token/error dumps.
- Operator: use safe codes and request IDs only.
