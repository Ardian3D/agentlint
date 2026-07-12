# Phase 4 Manual Test Checklist (Product Owner)

Internal only. Do not publish competition language on public surfaces.

## Prerequisites

```bash
docker compose up -d
pnpm db:migrate
```

Ensure repository-root `.env` exists (from `.env.example`) with at least:

- `DATABASE_URL`
- `PERSISTENCE_HASH_SECRET`

## Automated fixtures (required)

```bash
pnpm audit:fixture
```

The fixture CLI loads the **repository-root** `.env` via `loadRootEnvFile()` before reading
`DATABASE_URL` / `PERSISTENCE_HASH_SECRET`. It works when run from monorepo root or from
`packages/audit-engine` (pnpm filter cwd). Hosting/shell environment variables still take
priority over `.env`. There is no hard-coded `DATABASE_URL` fallback; missing required vars
fail closed with a clear error (secrets are never printed).

Expect:

- Each fixture prints `"deterministic": true` for two runs.
- `secret_leak` score ≤ 39 and **no** raw secret strings.
- `healthy_json` score high (≈99 / grade A).
- `unreachable` score ≤ 40.

## API regression

```powershell
Invoke-RestMethod http://127.0.0.1:4000/health
Invoke-RestMethod http://127.0.0.1:4000/ready
```

Both must succeed while API is running (`pnpm dev:api`).

## Sign-off

- [ ] Fixture runner deterministic
- [ ] Secret fixture redacts values
- [ ] Health/ready green
- [ ] No public audit route expected yet
- [ ] Ready to accept Phase 4 / plan Phase 5

**Status until checked:** Pending product-owner manual review.
