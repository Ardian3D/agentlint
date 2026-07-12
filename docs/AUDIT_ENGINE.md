# Deterministic Audit Engine (Phase 4)

- **Package:** `@agentlint/audit-engine`
- **Engine version:** `audit-engine-v1`
- **Score version:** `score-v1`
- **PRD:** v1.1 §11–14, §12 scoring

## Entry points

```ts
import { runDeterministicAudit, createSafeHttpClient } from "@agentlint/audit-engine";

const result = await runDeterministicAudit(
  {
    targetUrl: "https://api.example.com/health",
    source: "internal",
    mode: "passive_public",
    idempotencyKey: "…",
  },
  { db, hashSecret },
);
```

Live sampling always uses `createSafeHttpClient()` (never test transport).

Offline fixtures (internal only):

```ts
await runDeterministicAudit(
  {
    targetUrl: "https://fixture.example.com/x",
    source: "internal",
    mode: "passive_public",
    fixtureName: "healthy_json",
  },
  { db, hashSecret },
);
```

## Scripts

```bash
pnpm test:engine
pnpm test:architecture
pnpm audit:fixture
```

## Non-goals (later phases)

- DeepSeek AI enrichment
- Public `/audits` HTTP API
- x402 payment verification
- Active / ownership-verified modes
