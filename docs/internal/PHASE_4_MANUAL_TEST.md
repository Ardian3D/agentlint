# Phase 4 Manual Test Checklist (Product Owner)

Internal only. Do not publish competition language on public surfaces.

## Prerequisites

```bash
docker compose up -d
pnpm db:migrate
```

## Automated fixtures (required)

```bash
pnpm audit:fixture
```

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
