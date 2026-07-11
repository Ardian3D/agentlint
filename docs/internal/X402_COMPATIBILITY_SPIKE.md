# x402 Compatibility Spike (Phase 1)

- **Date:** 2026-07-11
- **Phase:** 1 (spike only — no payment routes)
- **Status:** Completed successfully
- **PRD reference:** ADR-002, Phase 7 payment integration, packages `@okxweb3/x402-*`

## Purpose

Reduce Phase 7 integration risk by confirming that official OKX x402 packages:

1. Are available on the npm registry.
2. Can be installed into the monorepo without breaking the dependency graph.
3. Expose TypeScript-recognizable exports for compile-time checks.

This spike **does not**:

- Create payment routes
- Request credentials
- Run transactions
- Implement production payment middleware
- Invent header names or payload shapes

## Packages inspected

| Package                 | Role                                         | Installed version | Spike result                |
| ----------------------- | -------------------------------------------- | ----------------- | --------------------------- |
| `@okxweb3/x402-express` | Express payment middleware / resource server | **0.1.1**         | Installed; exports verified |
| `@okxweb3/x402-core`    | Facilitator client / core types              | **0.1.0**         | Installed; exports verified |
| `@okxweb3/x402-evm`     | EVM scheme helpers                           | **0.2.1**         | Installed; exports verified |

## Installation approach

- Installed into `apps/api` with:
  ```bash
  pnpm --filter @agentlint/api add @okxweb3/x402-express @okxweb3/x402-core @okxweb3/x402-evm
  ```
- Exit code: **0**
- Dependency graph: no fatal peer conflicts observed with Express 5.2.1 / TypeScript 5.9.3
- Versions pinned via `pnpm-lock.yaml`

## Verified exports

Observed via Node ESM `import` from `apps/api` (2026-07-11). Names are from the installed packages only.

### `@okxweb3/x402-express@0.1.1`

| Export                            | Verified |
| --------------------------------- | -------- |
| `paymentMiddleware`               | Yes      |
| `paymentMiddlewareFromConfig`     | Yes      |
| `paymentMiddlewareFromHTTPServer` | Yes      |
| `x402ResourceServer`              | Yes      |
| `x402HTTPResourceServer`          | Yes      |
| `ExpressAdapter`                  | Yes      |
| `RouteConfigurationError`         | Yes      |
| `SETTLEMENT_OVERRIDES_HEADER`     | Yes      |
| `setSettlementOverrides`          | Yes      |

### `@okxweb3/x402-core@0.1.0`

| Export                 | Verified |
| ---------------------- | -------- |
| `OKXFacilitatorClient` | Yes      |
| `x402Version`          | Yes      |

### `@okxweb3/x402-evm@0.2.1`

| Export                           | Verified                           |
| -------------------------------- | ---------------------------------- |
| `ExactEvmScheme`                 | Yes                                |
| `UptoEvmScheme`                  | Yes                                |
| `AggrDeferredEvmClientScheme`    | Yes                                |
| `AggrDeferredEvmServerScheme`    | Yes                                |
| Additional ABI / Permit2 helpers | Present (not required for Phase 1) |

### Subpath `@okxweb3/x402-evm/exact/server`

| Export                   | Verified |
| ------------------------ | -------- |
| `ExactEvmScheme`         | Yes      |
| `registerExactEvmScheme` | Yes      |

## Compile-only probe

```text
apps/api/src/x402-spike.compile.ts
```

- Imports official exports listed above
- Not imported by `server.ts` or production routes
- Type-checked as part of `apps/api` `tsc` when included in `src/**/*`

## Compile result

| Check                                                 | Result                                 |
| ----------------------------------------------------- | -------------------------------------- |
| Package install                                       | Pass                                   |
| Runtime ESM import of exports                         | Pass                                   |
| TypeScript recognition (via monorepo typecheck/build) | Pass (re-verify with `pnpm typecheck`) |
| Production payment route                              | **Not implemented** (by design)        |

## Unknowns deferred to Phase 7

1. Exact HTTP 402 challenge header field names for the Node path
2. Payment signature / replay header names on request retry
3. POST route key syntax vs sample GET routes in seller docs
4. Settlement callback fields required for DB persistence
5. Facilitator credential provisioning workflow in production
6. Exact constructor / options shapes for `paymentMiddleware` + `OKXFacilitatorClient` in production config

**Do not invent SDK APIs.** Re-verify against installed package types and official OKX seller documentation during Phase 7.

## Phase 7 risks

| Risk                                              | Impact   | Mitigation                                                                                      |
| ------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| Middleware option shapes differ from early docs   | High     | Isolate adapter; pin versions; integration tests with mocked facilitator                        |
| Express 5 + middleware edge cases                 | Medium   | Packages installed against Express 5.2.1 without install conflict; still need route-level tests |
| Header names wrong → free audits or false rejects | Critical | Follow installed types + facilitator verification; never skip server-side verify                |
| Credentials missing at listing time               | Critical | Provision OKX portal keys before Phase 7 hard gate                                              |

## Decision log

| Decision                                 | Rationale                                          |
| ---------------------------------------- | -------------------------------------------------- |
| Spike in Phase 1, implement in Phase 7   | PRD forbids payment routes in Phase 1              |
| Keep packages as `apps/api` dependencies | Official seller path is Express-oriented (ADR-002) |
| No custom smart contract                 | ADR-003                                            |
| Document failures honestly               | Prevent silent architecture drift                  |

## Result summary

| Item                   | Value                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------- |
| Install status         | **Success**                                                                             |
| Versions               | express `0.1.1`, core `0.1.0`, evm `0.2.1`                                              |
| TypeScript recognition | Verified exports importable; compile probe present                                      |
| Blocker for Phase 7?   | **No install blocker.** Integration unknowns remain (headers, settlement, credentials). |
