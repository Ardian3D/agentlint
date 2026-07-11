# ADR-001: Monorepo with pnpm Workspaces and Turborepo

- **Status:** Accepted
- **Date:** 2026-07-11
- **PRD reference:** Sections 17, 20.1, 21, Phase 1
- **Deciders:** Product architecture (PRD v1.1)

## Context

AgentLint consists of multiple deployable surfaces and shared libraries:

- `apps/web` — Next.js 16 product website, audit form, public reports, ops UI
- `apps/api` — Express A2MCP / paid audit API with x402 middleware
- Shared packages for audit engine, AI enrichment, database schema, shared Zod schemas, UI primitives, and config

These surfaces share domain types (Finding, Score, Audit input), SSRF safety utilities, scoring formulas, and environment validation. They must stay version-aligned so a report produced by the API renders correctly on the web app.

## Decision

Use a **single monorepo** managed with:

| Tool                                                  | Role                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------- |
| **pnpm workspaces**                                   | Package manager and workspace linking                                  |
| **Turborepo**                                         | Task orchestration (`build`, `lint`, `typecheck`, `test`) with caching |
| **TypeScript project references / shared `tsconfig`** | Strict mode across packages                                            |

Target root layout (Phase 1+):

```text
apps/web
apps/api
packages/audit-engine
packages/ai
packages/database
packages/shared
packages/config
packages/ui
```

## Alternatives Considered

| Alternative                                | Why rejected for MVP                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Separate repositories (polyrepo)           | Coordination overhead; shared types and scoring drift risk; slower iteration under deadline |
| npm / yarn workspaces only                 | pnpm is PRD-mandated; better disk efficiency and strict dependency isolation                |
| Nx instead of Turborepo                    | Heavier tooling surface for an MVP; Turborepo matches PRD                                   |
| Single Next.js app hosting API routes only | Conflicts with Express + OKX x402 seller SDK (see ADR-002)                                  |

## Consequences

**Positive**

- One command surface for lint, typecheck, test, and build
- Shared packages prevent duplicated SSRF and scoring logic
- Independent deploy targets (`web` vs `api`) remain possible via workspace filters

**Negative / costs**

- Initial monorepo bootstrap is Phase 1 work (not present in Phase 0)
- Contributors must understand workspace boundaries
- CI must install from the monorepo root

## Risks

| Risk                                            | Mitigation                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Accidental coupling between web and API         | Keep packages dependency direction acyclic: `apps` → `packages`, never reverse for domain code |
| Slow installs                                   | Use pnpm lockfile; pin Node engines to 20.9+                                                   |
| Turborepo misconfiguration hiding test failures | Root scripts must fail on any package failure; no silent `                                     |     | true` |

## Notes for Implementation

- Phase 0 repository is documentation-only; monorepo packages are created in **Phase 1**.
- Node.js minimum: **20.9+** (Next.js 16 requirement). Local audit environment has Node **v22.17.1** (compatible).
- `pnpm` is not yet installed in the audited local environment; install via Corepack or npm before Phase 1.
