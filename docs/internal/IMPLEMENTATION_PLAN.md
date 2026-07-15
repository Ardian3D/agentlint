# AgentLint Implementation Plan (Internal)

- **Created:** 2026-07-11
- **PRD:** v1.1 (`PRD_AGENTLINT.md` / `AgentLint_PRD_Claude_Code_v1.1.md`)
- **Scope of this document:** Plan for Phases 1–10 after Phase 0 foundation

---

## 1. Repository condition summary (post Phase 0)

| Item              | State                                                        |
| ----------------- | ------------------------------------------------------------ |
| Application code  | **None** — documentation-only repository                     |
| Next.js / Express | Not created                                                  |
| Database / Redis  | Not created                                                  |
| Package manager   | No `package.json`; **pnpm not installed** on audited machine |
| Git               | **Not initialized**                                          |
| Secrets           | None found; `.gitignore` added                               |
| Logo              | **Not present** — need Phase 6                               |
| Design references | One JPG mockup in `design-references/`                       |
| Node.js           | v22.17.1 (satisfies Next.js 16 ≥ 20.9)                       |

Phase 0 established ADRs, risk register, env template, public/internal docs boundary, and public-copy strategy. **No feature implementation yet.**

---

## 2. Phase order (1–10)

| Phase | Title                                 | Difficulty    | Depends on                                                       |
| ----: | ------------------------------------- | ------------- | ---------------------------------------------------------------- |
|     1 | Monorepo and core infrastructure      | Sedang        | Phase 0 complete; pnpm available                                 |
|     2 | Database, domain types, persistence   | Sedang–Tinggi | Phase 1                                                          |
|     3 | Target safety guard                   | Tinggi        | Phase 1 (package shell); ideally Phase 2 types                   |
|     4 | Deterministic audit engine            | Tinggi        | Phase 3 (release-blocking)                                       |
|     5 | DeepSeek enrichment                   | Sedang        | Phase 4                                                          |
|     6 | Web product and public reports        | Tinggi        | Phase 2 + 4; AI optional via fallback                            |
|     7 | OKX x402 and A2MCP                    | Sangat tinggi | Phase 4 + API shell; credentials                                 |
|     8 | Operations, analytics, abuse controls | Sedang        | Phases 2, 4, 7                                                   |
|     9 | Hardening and production deployment   | Tinggi        | All prior gates — **planning started 2026-07-16** (not ACCEPTED) |
|    10 | Listing, demo, public launch          | Sedang–Tinggi | Phase 9 + stable paid path                                       |

**Recommended critical path:**

```text
0 → 1 → 2 → 3 → 4 → 5
              ↘ 6 (UI can start after 4; mock AI ok in dev)
              ↘ 7 (payment spike as early as API exists; hard gate before listing)
                    → 8 → 9 → 10
```

Phase 5 and Phase 6 can partially overlap after Phase 4 if ownership is clear. Phase 7 must not block Phase 4 completion, but listing (Phase 10) is blocked without Phase 7.

---

## 3. Gates

### 3.1 Release gate (public deployment)

- Phase 3 target guard acceptance criteria **pass**
- No critical unresolved security issues
- `pnpm test:public-copy` passes
- Secrets not in client bundles

### 3.2 Security gate

- SSRF / DNS rebinding / redirect / oversized body tests pass
- Redaction tests pass
- Admin routes protected before ops UI goes live

### 3.3 Payment gate (before ASP submit)

- Unpaid → HTTP 402 with valid challenge
- Valid payment → single audit
- Invalid payment → no audit
- Duplicate replay → no duplicate work
- Production paid mode refuses start without payment config
- At least one real production-value payment before listing (PRD)

### 3.4 Deployment gate

- Web + API HTTPS
- `/health` and `/ready` pass
- DB migrate on deploy
- Rollback steps documented
- Smoke tests recorded

---

## 4. Early verification (do before deep feature work)

| Item                                                            | When                      | Why                             |
| --------------------------------------------------------------- | ------------------------- | ------------------------------- |
| Install pnpm + enable Corepack                                  | Start of Phase 1          | Required monorepo tool          |
| `create-next-app` with Next.js **16.x**                         | Phase 1                   | Confirm install path on Windows |
| Local Postgres + Redis via Docker Compose                       | Phase 1–2                 | Persistence and rate limits     |
| OKX Developer Portal credentials                                | Before Phase 7            | Facilitator client              |
| DeepSeek API key                                                | Before Phase 5 live tests | Enrichment                      |
| X Layer testnet faucet funds                                    | Phase 7                   | Safe payment dry-run            |
| Domain + hosting accounts (Vercel + Railway/Render)             | Phase 9 prep              | Deploy                          |
| Confirm `deepseek-v4-flash` JSON mode / reasoning_effort params | Phase 5                   | Model API nuances               |

---

## 5. Potential blockers

1. **pnpm missing** on developer machine — install before Phase 1.
2. **Git not initialized** — initialize before collaborative work / CI.
3. **OKX API credentials** not provisioned — blocks live x402.
4. **x402 middleware details** (header names, POST route config) — re-verify against installed SDK in Phase 7; do not invent APIs.
5. **Logo assets missing** — placeholder brand type ok early; real logo for Phase 6 polish.
6. **Deadline pressure** — protect Phase 3 and 4 quality; cut Phase 11 entirely.
7. **Windows networking quirks** for Docker Postgres/Redis — document WSL alternative if needed.

---

## 6. Packages and files expected (high level)

### Phase 1

```text
package.json, pnpm-workspace.yaml, turbo.json
apps/web/** (Next.js 16)
apps/api/** (Express + TS)
packages/shared, packages/config
docker-compose.yml
.github/workflows/ci.yml (optional if time; at least local scripts)
scripts/public-copy/* wired as pnpm test:public-copy
```

### Phase 2

```text
packages/database/schema, migrations
repositories, seed
```

### Phase 3–4

```text
packages/audit-engine/src/target-guard/**
packages/audit-engine/src/checks/**
packages/audit-engine/src/scoring/**
mock target fixtures
```

### Phase 5

```text
packages/ai/**
```

### Phase 6

```text
apps/web marketing, /audit, /reports/[slug], badge, docs pages
design tokens (charcoal, electric lime)
```

### Phase 7

```text
apps/api x402 middleware, POST /asp/v1/audit
docs/OKX_LISTING.md
```

### Phase 8–10

```text
ops dashboard, metrics, OPERATIONS.md, DEPLOYMENT.md, launch artifacts (internal)
```

---

## 7. Root scripts target map

| Script                                                      | Available after                       |
| ----------------------------------------------------------- | ------------------------------------- |
| `pnpm dev` / `dev:web` / `dev:api`                          | Phase 1                               |
| `pnpm lint` / `typecheck` / `build`                         | Phase 1                               |
| `pnpm test` / `test:unit` / `test:integration` / `test:e2e` | Phase 1 shell; real coverage Phase 3+ |
| `pnpm test:public-copy`                                     | Phase 1 (strategy exists in Phase 0)  |
| `pnpm db:generate` / `db:migrate` / `db:seed`               | Phase 2                               |
| `pnpm format`                                               | Phase 1                               |

**Phase 0 policy:** Do not add fake root scripts that print success. Phase 0 only adds a standalone Node public-copy checker that runs with `node` (no monorepo required).

---

## 8. Testing strategy

| Layer           | Tool                          | Focus                                     |
| --------------- | ----------------------------- | ----------------------------------------- |
| Unit            | Vitest                        | Guard, scoring, redaction, schemas        |
| Integration     | Vitest + Supertest + fixtures | API, DB, Redis, mocked DeepSeek/x402      |
| E2E             | Playwright                    | Landing, form, report, badge, a11y basics |
| Security        | Dedicated suite               | SSRF matrix from PRD §31.4                |
| Public identity | `test:public-copy`            | Forbidden competition language            |

Coverage targets per PRD: audit-engine high statement coverage; target-guard ~95% branch where practical.

---

## 9. Rollback strategy

| Layer                    | Rollback approach                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------- |
| Web (Vercel)             | Redeploy previous deployment / git tag                                             |
| API (Railway/Render/Fly) | Redeploy previous image/commit; keep env vars                                      |
| Database                 | Forward-only Drizzle migrations; write reversible data jobs; backup before Phase 9 |
| Feature flags            | `X402_ENABLED`, `AI_ENRICHMENT_ENABLED`, audit kill switch                         |
| Bad payment deploy       | Disable paid mode; keep free preview + reports read-only if needed                 |

Never run destructive DB drops in production without explicit operator approval.

---

## 10. Design-references strategy

- Source: `design-references/d2900dedd2bef316ee325370a84a82d6.jpg`
- Use only for **quality bar**: hero scale, whitespace, modular cards, mockup focus
- **Do not** copy XAGENT branding, purple-first palette, WordPress template structure, or illustrations
- Full guidance: `docs/internal/DESIGN_DIRECTION.md`
- Implementation phase: **Phase 6** (no landing page in Phase 0)

---

## 11. Difficulty notes by phase

| Phase | Why this difficulty                                             |
| ----: | --------------------------------------------------------------- |
|     1 | Standard monorepo setup; Windows path/tooling friction possible |
|     2 | Schema design must match scoring/report model carefully         |
|     3 | Security-critical; many IP edge cases                           |
|     4 | Large check catalog + deterministic scoring                     |
|     5 | Contained if Phase 4 solid; injection discipline required       |
|     6 | UX polish + a11y + identity copy under time pressure            |
|     7 | External SDK + credentials + real money path                    |
|     8 | Breadth of ops features; can be MVP-thin                        |
|     9 | Integration under real network conditions                       |
|    10 | Non-code coordination; listing latency outside our control      |

---

## 12. Phase 0 → Phase 1 handoff checklist

- [x] PRD read and copied to `PRD_AGENTLINT.md`
- [x] ADRs 001–003
- [x] Risk register
- [x] `.env.example`
- [x] Public/internal docs split
- [x] Public-copy strategy + dictionary
- [x] Design direction note
- [x] Phase 0 report
- [ ] Install pnpm
- [ ] `git init` (if desired by maintainers)
- [ ] Provision no secrets into repo
- [ ] Begin Phase 1 monorepo only after Phase 0 report review
