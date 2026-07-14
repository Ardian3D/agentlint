# Abuse Controls (Phase 8)

## Rate limits (Redis)

| Dimension                     | Default            | Failure policy             |
| ----------------------------- | ------------------ | -------------------------- |
| Global new audits / minute    | 60 / 60s           | Fail-closed on Redis error |
| Per hashed client IP (create) | 10 / hour          | Fail-closed                |
| Per target hostname (create)  | 5 / hour           | Fail-closed                |
| Public status polls           | 60 / minute        | Fail-open (documented)     |
| Public report reads           | 120 / minute       | Fail-open                  |
| Payment status reads          | 60 / minute        | Fail-open when limited     |
| Paid verification (signature) | 30 / minute per IP | Fail-closed                |
| Operator API                  | 60 / minute per IP | Fail-closed                |

Subjects are **hashed** with `PERSISTENCE_HASH_SECRET` before Redis keys. Raw IPs are not stored long-term.

### Proxy trust

- `TRUST_PROXY=false` (default): ignore client-supplied `X-Forwarded-For`
- `TRUST_PROXY=true`: only when API sits behind a trusted reverse proxy that appends XFF

## Concurrency leases

Redis ZSET leases (TTL-bounded, stale-recoverable):

- Global outbound audits (`AUDIT_GLOBAL_CONCURRENCY`, default 10)
- Per-host concurrent execution (`AUDIT_PER_HOST_CONCURRENCY`, default 1)

When capacity is full, jobs are **requeued** without marking the audit failed.

## Target denylist

Rule types (no user regex):

- `exact_hostname`
- `hostname_suffix` (host and subdomains; not `notexample.com` for `example.com`)
- `exact_origin` (scheme + host + non-default port)

Checked:

1. Before free audit preparation
2. Before paid challenge creation
3. Before queued target execution

Public error: `TARGET_NOT_AVAILABLE` (no rule details).

If blocked **after** payment settled (denylist re-check at execution):

1. Do **not** re-pay or re-settle.
2. Do **not** call the target.
3. Audit is marked terminal with safe code `TARGET_NOT_AVAILABLE` (no rule details).
4. Settled payment intent is **preserved** (financial ledger intact).
5. Operator must treat as **action required** (manual review / refund / goodwill per policy).
6. Public UX must **not** instruct the user to pay again.
7. Refund/manual resolution is **operator procedure**, not automated on-chain reverse.

Residual risk: Unicode confusable hostnames are not fully folded; block both Unicode and punycode forms when required.

## Intake and execution switches

See `docs/OPERATIONS.md`. Intake pause ≠ execution pause ≠ reconciliation stop.
