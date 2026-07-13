# Phase 7 Report: x402 V2 Payment Gating on X Layer Testnet

## 1. Phase Status

| Field             | Value                                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| **Status**        | **Implemented (automated)** — product-owner payment review **pending**; security audit **pending** |
| **Compatibility** | **SUPPORTED** (see `docs/internal/PHASE_7_X402_XLAYER_COMPATIBILITY.md`)                           |
| **Date**          | 2026-07-14                                                                                         |
| **Starting SHA**  | `f54cf94be15278c50ec567f1961c95130f8ff92e`                                                         |
| **Ending SHA**    | See §32 (local commit on `master`; no remote)                                                      |
| **Protocol**      | x402 **V2** (`x402Version = 2`)                                                                    |
| **Network**       | X Layer **testnet** only when paid mode enabled (`eip155:1952` / chain `1952`)                     |
| **Default**       | `X402_ENABLED=false`                                                                               |
| **PRD version**   | v1.1                                                                                               |
| **Local branch**  | `master`                                                                                           |
| **Migration**     | `0004_payment_intents`                                                                             |

**Do not start Phase 8 until product-owner payment review is accepted.**

## 2. Starting SHA

`f54cf94be15278c50ec567f1961c95130f8ff92e` — `docs: accept phase 6 product and visual review`

## 3. Ending SHA

Local commit: `feat: implement phase 7 x402 v2 testnet payments` (see §32 / `git log -1`).

## 4. Objective

Implement HTTP-native x402 V2 payment gating for the PRD paid A2MCP resource on X Layer testnet, with:

- server-authoritative requirements
- facilitator verify + settle
- replay / idempotency protection
- no client tx-hash proof
- no impact on deterministic audit scoring
- offline fixtures and fail-closed defaults

## 5. PRD Paywall Surface

| Resource                 | Role                              |
| ------------------------ | --------------------------------- |
| **`POST /asp/v1/audit`** | **Paid** (HTTP 402 until settled) |
| `POST /api/v1/audits`    | Free / preview (unchanged)        |
| Report / status GETs     | Not independently paywalled       |

PRD §23.5 is the paid endpoint. No ambiguity requiring a stop.

## 6. x402 V2 Compatibility

| Item                   | Result                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------ |
| Phase 1 spike packages | `@okxweb3/x402-express@0.1.1`, `@okxweb3/x402-core@0.1.0`, `@okxweb3/x402-evm@0.2.1` |
| Phase 1 protocol       | **V2** (`x402Version = 2`)                                                           |
| Headers                | `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`                          |
| Scheme                 | `exact`                                                                              |
| Network ID             | CAIP-2                                                                               |
| Migration              | No major package migration; production wiring + isolation required                   |

## 7. X Layer Testnet Verification

| Field                | Value                                                                        |
| -------------------- | ---------------------------------------------------------------------------- |
| Chain ID             | 1952 (`0x7a0`)                                                               |
| CAIP-2               | `eip155:1952`                                                                |
| RPC                  | `https://testrpc.xlayer.tech/terigon` (also `https://xlayertestrpc.okx.com`) |
| Explorer (display)   | `https://www.okx.com/web3/explorer/xlayer-test`                              |
| Gas token            | OKB                                                                          |
| Mainnet when enabled | **Refused**                                                                  |

## 8. Asset Verification

| Field                    | Value                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| Address                  | `0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c` (from official x402-evm map + on-chain code) |
| Symbol                   | USDT0 / USD₮0 (display)                                                                   |
| Decimals                 | 6                                                                                         |
| Mechanism                | EIP-3009 preferred; Permit2 + proxy present on testnet                                    |
| Mainnet asset on testnet | No code — not reused                                                                      |

## 9. Facilitator Decision

**Hosted OKX facilitator** for production activation.

- Automated tests inject `FacilitatorTransport` only (no internet).
- Production paid mode requires OKX credentials when `NODE_ENV=production` and `X402_ENABLED=true`.
- Fail closed on facilitator unavailable / timeout / invalid settle.

## 10. Architecture

```text
apps/api
  → PaymentApplicationService (@agentlint/payments)
  → FacilitatorAdapter (injected transport | optional HTTP)
  → PaymentIntentRepository / PaymentEventRepository
apps/web → public DTO + PaymentPanel + EIP-1193 adapter only
audit-engine ✗ no payments imports
ai-enrichment ✗ no payments imports
```

Package: `packages/payments/`

## 11. HTTP 402 Contract

Unauthenticated unpaid ASP create:

- Status **402**
- Header `PAYMENT-REQUIRED` (base64url JSON accepts)
- Safe JSON body: challenge summary, `testnet: true`, no internal UUID, no secrets
- Client price/asset/recipient/txHash fields rejected with 400

## 12. Payment Requirements

Server-generated binding:

- version 2, scheme `exact`, CAIP-2 network, asset, integer amount, payTo, resource `/asp/v1/audit`, TTL, price version, requirement id

## 13. Verify Flow

Parse `PAYMENT-SIGNATURE` → size limit → bind fields → CAS `verification_pending` → facilitator `verify` → CAS `verified` (not unlock).

## 14. Settle Flow

CAS `settlement_pending` → facilitator `settle` → only `success` → CAS **`settled`** unlocks → then audit create + attach public handle.

Pending settle → **202** settlement_pending (do not re-pay immediately).

## 15. Payment State Machine

`required` → `verification_pending` → `verified` → `settlement_pending` → **`settled`**

Also: `failed`, `expired`, `replayed`. Terminal states do not reverse. **`verified` does not unlock.**

## 16. Resource Binding

`payment_intents` stores requirement id/hash, operation type, resource, network, asset, amount base units, recipient, expiry, protocol, scheme, idempotency hash, request fingerprint, auth fingerprint, settlement tx, public handle, timestamps.

## 17. Replay Protection

- Unique authorization fingerprint
- Unique settlement tx hash when set
- One intent per protected operation (idempotency key)
- Cross-intent fingerprint reuse rejected
- Wrong network/asset/amount/recipient/resource/expiry rejected

## 18. Idempotency

Coordinates Idempotency-Key + request fingerprint + payment settle + audit create (Phase 6 outbox/queue model). Same key + body → same intent/operation; body conflict → 409.

## 19. Persistence

- New table `payment_intents` (migration `0004`)
- Reuse `payment_events` after settle when audit UUID available
- Amounts as integer digit strings
- No raw signed payloads / secrets stored

## 20. Pricing

Config-driven integer base units (`X402_PRICE_BASE_UNITS`). Symbol is display only. Price version stored on intent. No client override. No fiat FX service.

## 21. Wallet UX

- Payment panel on audit page (Phase 6 design tokens)
- Testnet badge; no auto-connect; no seed phrase
- EIP-1193 adapter; switch to X Layer testnet user-initiated
- Free form path unchanged

## 22. Failure and Uncertain Settlement Policy

| Case                       | Behavior                                                                      |
| -------------------------- | ----------------------------------------------------------------------------- |
| x402 disabled              | ASP 503; free path OK                                                         |
| Facilitator down           | Safe unavailable; no paid audit                                               |
| Settlement pending         | 202; do not demand immediate re-pay                                           |
| Duplicate / overpay        | No auto-refund (Phase 7); document manual ops                                 |
| Enqueue after settle fails | Intent stays settled without consume-twice; recoverable via retry/idempotency |

## 23. Privacy and Logging

No private keys, auth headers, full payment headers, or facilitator raw errors in public responses/logs. Logs use prefixes / safe fields only.

## 24. Fixtures

`pnpm x402:fixture` — 24 offline cases (unpaid 402, settle once, wrong network/chain/asset/amount/recipient/resource, expired, malformed/oversized header, invalid signature, timeouts, 429 then success, settle fail/pending, replay, concurrent CAS, idempotency, enqueue failure, refresh settled, disabled, unsupported network).

Optional: `pnpm x402:smoke` (manual confirm only; not run for automated acceptance).

## 25. Tests Added

- `packages/payments` unit: config, binding, fixtures, architecture isolation
- `apps/api` integration: ASP 402, settle unlock, pending no unlock, overrides rejected, idempotent retry, free path intact
- Architecture: API no direct `@okxweb3` in production routes; ASP no markPaid/debug

## 26. Exact Command Results

| Command                       | Result                                                      |
| ----------------------------- | ----------------------------------------------------------- |
| `docker compose up -d` / `ps` | Pass (postgres + redis healthy)                             |
| `pnpm install`                | Pass                                                        |
| `pnpm db:migrate`             | Pass (`0004_payment_intents`; also on `agentlint_api_test`) |
| `pnpm lint`                   | Pass                                                        |
| `pnpm typecheck`              | Pass                                                        |
| `pnpm test`                   | Pass                                                        |
| `pnpm test:integration`       | Pass                                                        |
| `pnpm test:security`          | Pass                                                        |
| `pnpm test:architecture`      | Pass                                                        |
| `pnpm test:engine`            | Pass                                                        |
| `pnpm test:ai`                | Pass                                                        |
| `pnpm test:web`               | Pass                                                        |
| `pnpm test:api`               | Pass (incl. 8 ASP payment integration tests)                |
| `pnpm test:e2e`               | Pass (26)                                                   |
| `pnpm test:accessibility`     | Pass (5)                                                    |
| `pnpm test:payments`          | Pass (16)                                                   |
| `pnpm test:public-copy`       | Pass                                                        |
| `pnpm format:check`           | Pass                                                        |
| `pnpm build`                  | Pass                                                        |
| `pnpm audit:fixture`          | Pass (Phase 4 scores unchanged)                             |
| `pnpm ai:fixture`             | Pass                                                        |
| `pnpm x402:fixture`           | Pass (25/25)                                                |
| `pnpm x402:smoke`             | **Not run** (manual; no claim of success)                   |

Live `/health` and `/ready` require a running API process; not claimed in this session unless started.

## 27. Phase 4–6 Regression

Verified unchanged: Phase 4 fixture scores (healthy_json 99/A, invalid_json 65/D, secret_leak 39/F, stack_trace 69/D, inconsistent_status 89/B, unreachable 40/F); Phase 5 AI fixtures; free public API; report opaque handles. Payment gate is additive on `/asp/v1/audit` only.

## 28. Security Review

| Control                      | Status      |
| ---------------------------- | ----------- |
| Testnet-only when enabled    | Yes         |
| No client tx-hash proof      | Yes         |
| Settled-only unlock          | Yes         |
| Header size limits           | Yes         |
| No secrets in public DTO     | Yes         |
| No custom contract           | Yes         |
| Product-owner payment review | **Pending** |
| Independent security audit   | **Pending** |

## 29. Database Verification

Migration `0004_payment_intents` + journal entry. Repository CAS transitions. Unique indexes on requirement_id, auth fingerprint, settlement tx.

## 30. Manual Validation Status

**Pending** — see `docs/internal/PHASE_7_MANUAL_TEST.md`.

## 31. Risk Register Changes

Updated R-010 (adapter isolation + fixtures), R-011 (fingerprint/CAS). Residual: live facilitator credentials, wallet UX review, mainnet still out of scope.

## 32. Git Status

| Item          | Value                                              |
| ------------- | -------------------------------------------------- |
| Branch        | `master`                                           |
| Message       | `feat: implement phase 7 x402 v2 testnet payments` |
| Verify SHA    | `git log -1 --format=%H`                           |
| Remote / push | **None** (not created, not pushed)                 |

## 33. Known Issues

1. Live hosted facilitator path needs OKX credentials + optional official client wiring at deploy time; HTTP placeholder fails closed without transport.
2. Browser wallet signing of full EIP-3009 typed data is adapter-ready but full end-to-end wallet UX depends on live testnet funds (manual).
3. Optional smoke not claimed unless run.

## 34. Deviations from PRD

None material: paid surface is `POST /asp/v1/audit`; free preview remains; no custom contract; testnet-first.

## 35. Blockers and Uncertainties

Compatibility is **not blocked**. Remaining non-code gates: product-owner payment review + security audit before production paid enablement.

## 36. Remaining Work

1. Product-owner manual checklist (`PHASE_7_MANUAL_TEST.md`)
2. Security review of payment path
3. Provision OKX facilitator credentials for live testnet demo
4. Optional live `x402:smoke` with funded testnet wallet

## 37. Recommended Next Phase

**Do not recommend Phase 8** until product-owner payment review is completed and accepted.
