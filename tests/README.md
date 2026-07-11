# Tests

Cross-cutting test notes for the AgentLint monorepo.

## Layout

| Location                                | Purpose                                                         |
| --------------------------------------- | --------------------------------------------------------------- |
| `apps/api/src/**/*.unit.test.ts`        | API unit tests                                                  |
| `apps/api/src/**/*.integration.test.ts` | API integration tests (Supertest; optional live Postgres/Redis) |
| `apps/web/**/*.test.ts`                 | Web unit tests (Vitest)                                         |
| `apps/web/e2e/`                         | Playwright smoke tests                                          |
| `packages/*/src/**/*.test.ts`           | Shared package unit tests                                       |
| `scripts/public-copy/check.test.mjs`    | Public-copy scanner unit tests                                  |

## Commands

From repository root:

```bash
pnpm test
pnpm test:unit
pnpm test:integration
pnpm test:e2e
pnpm test:public-copy
```

## CI policy (Phase 1)

- Unit tests run without external services.
- Integration tests for `/ready` may connect to Postgres/Redis when available.
- CI provides Postgres and Redis service containers so readiness checks exercise real dependencies.
- Public-copy and build always run in CI.
