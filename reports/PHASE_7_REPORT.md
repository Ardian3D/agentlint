# Phase 7 Report: x402 V2 Payment Gating on X Layer Testnet

## 1. Phase Status

| Field                            | Value                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| **Status**                       | **ACCEPTED** — product-owner X Layer testnet payment review complete                         |
| **Manual review**                | **Completed / Accepted** (sign-off **2026-07-15**)                                           |
| **Compatibility**                | **SUPPORTED** (see `docs/internal/PHASE_7_X402_XLAYER_COMPATIBILITY.md`)                     |
| **Date**                         | 2026-07-15 (acceptance)                                                                      |
| **Starting SHA**                 | `f54cf94be15278c50ec567f1961c95130f8ff92e`                                                   |
| **Phase 7 impl**                 | `629496b66e1a34ae2f52afdae831c986a1b4bc8b`                                                   |
| **Security closure SHA**         | `32ea91745db7d39466e9b7f83965da27f386cad0`                                                   |
| **Final source commit reviewed** | `81efbb542bc02147a706249871b5d998bc44687f` (`fix: reset stale x402 payment sessions safely`) |
| **Protocol**                     | x402 **V2** (`x402Version = 2`)                                                              |
| **Network**                      | X Layer **testnet** only when paid mode enabled (`eip155:1952` / chain `1952`)               |
| **Default**                      | `X402_ENABLED=false`                                                                         |
| **PRD version**                  | v1.1                                                                                         |
| **Local branch**                 | `master`                                                                                     |
| **Migrations**                   | `0004_payment_intents` + `0005_payment_security_closure`                                     |

**Phase 7 is ACCEPTED.** Recommended next phase: **Phase 8 — Operations, Analytics, and Abuse Controls** (not started in the documentation acceptance commit).

## 2. Starting SHA

`f54cf94be15278c50ec567f1961c95130f8ff92e` — `docs: accept phase 6 product and visual review`

## 3. Ending SHA

`32ea91745db7d39466e9b7f83965da27f386cad0` — `fix: close phase 7 payment security gaps`

(Phase 7 implementation baseline: `629496b66e1a34ae2f52afdae831c986a1b4bc8b` — `feat: implement phase 7 x402 v2 testnet payments`. Later docs-only commits may pin/format this report; they do not change the security-closure ending SHA.)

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

**Hosted OKX facilitator** via official `OKXFacilitatorClient` for production activation.

- Production path (`NODE_ENV=production` + `X402_ENABLED=true` + complete credentials) creates the official hosted OKX client inside `@agentlint/payments` only.
- Credentials (API key, secret, passphrase) are passed only to the official client/adapter — never DB, logs, error responses, or browser bundles.
- Automated tests inject `FacilitatorTransport` / mock OKX client only (no internet).
- Missing production credentials → **fail closed at startup**.
- Fail closed on facilitator unavailable / timeout / invalid settle.
- Unauthenticated placeholder HTTP facilitator is **not** used on the production path.

## 10. Architecture

```text
apps/api
  → PaymentApplicationService (@agentlint/payments)
  → createFacilitatorAdapter
       → production: official OKXFacilitatorClient (okx-facilitator-client.ts)
       → tests: injected FacilitatorTransport / mock client (offline)
  → PaymentIntentRepository / PaymentEventRepository
  → PaymentReconciliationService + SettledAuditRecoveryService (workers)
apps/web → AuditWorkspace (shared form + mode selector) + PaymentPanel + @agentlint/payments/browser + EIP-1193 (connect-on-click)
audit-engine ✗ no payments imports
ai-enrichment ✗ no payments imports
@okxweb3/* ✗ only in approved payments adapters (facilitator + buyer auth builder)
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

Also: `failed`, `expired`, `manual_review`. Terminal states do not reverse. **`verified` does not unlock.** Status `replayed` was removed (dead/generic unlock risk); settled retries return the existing settled operation only.

## 16. Resource Binding

`payment_intents` stores requirement id/hash, operation type, resource, network, asset, amount base units, recipient, expiry, protocol, scheme, idempotency hash, request fingerprint, auth fingerprint, settlement tx, public handle, timestamps.

## 17. Replay Protection

- Unique authorization fingerprint
- Unique settlement tx hash when set
- One intent per protected operation (idempotency key)
- Cross-intent fingerprint reuse rejected
- Wrong network/asset/amount/recipient/resource/expiry rejected

## 18. Idempotency

`POST /asp/v1/audit` **requires** `Idempotency-Key` (safe 400 if missing). Coordinates key + always-on request fingerprint + payment settle + audit create (Phase 6 outbox/queue model). Same key + body → same intent/requirement/audit/handle; same key + different body → 409 `IDEMPOTENCY_CONFLICT`; same authorization + different key → `PAYMENT_REPLAY` (no new intent/audit).

## 19. Persistence

- Table `payment_intents` (migration `0004_payment_intents`)
- Security closure migration `0005_payment_security_closure`: owner claim/fencing columns, reconcile counters, request_snapshot, unique idempotency_key_hash, reconcile/orphan indexes, amount digit-string CHECK, status CHECK (incl. `manual_review`)
- Reuse `payment_events` after settle when audit UUID available
- Amounts as integer digit strings
- Unique requirement id, authorization fingerprint, settlement tx hash (when set)
- No raw signed payloads / secrets stored

## 20. Pricing

Config-driven integer base units (`X402_PRICE_BASE_UNITS`). Symbol is display only. Price version stored on intent. No client override. No fiat FX service.

## 21. Wallet UX

- Paid audit panel on audit page (Phase 6 design tokens); free path unchanged
- TESTNET badge; network / token / exact amount / recipient / protected operation shown before signing
- Wallet connect **only on user click**; no auto-connect; no seed phrase / private key
- Official **ExactEvmScheme** buyer authorization builder (`@agentlint/payments/browser`) — not a hand-rolled typed-data schema
- EIP-1193 account/chain validation; user-initiated switch to X Layer testnet
- Official `PAYMENT-SIGNATURE` path; handles verifying / settlement_pending / settled / failed / expired / facilitator unavailable
- Automated wallet tests: deterministic mock EIP-1193 + official auth builder offline
- **Live facilitator wallet acceptance: NOT CLAIMED** until manual testnet review

## 22. Failure and Uncertain Settlement Policy

| Case                       | Behavior                                                                                       |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| x402 disabled              | ASP 503; free path OK                                                                          |
| Facilitator down           | Safe unavailable; no paid audit; reconcile retries bounded                                     |
| Settlement pending         | stays `settlement_pending`; user “do not pay again”; **no auto re-settle**                     |
| Settlement status trusted  | reconcile via `getSettleStatus(txHash)` → settled / failed / still pending                     |
| Uncertain / no tx hash     | bounded policy → safe `manual_review` (no false success; no auto re-pay demand)                |
| Duplicate / overpay        | No auto-refund (Phase 7); document manual ops                                                  |
| Enqueue after settle fails | Intent stays settled; `SettledAuditRecoveryService` creates/attaches audit once (no re-settle) |

## 23. Privacy and Logging

No private keys, auth headers, full payment headers, or facilitator raw errors in public responses/logs. Logs use prefixes / safe fields only.

## 24. Fixtures

`pnpm x402:fixture` — **43/43** offline cases, including original payment gating (unpaid 402, settle once, wrong network/chain/asset/amount/recipient/resource, expired, malformed/oversized header, invalid signature, timeouts, 429 then success, settle fail/pending, replay, concurrent CAS, idempotency, enqueue failure, refresh settled, disabled, unsupported network) plus security-closure cases (production facilitator wiring, missing credentials fail closed, reconcile success/failure/pending, crash recovery, dual recovery/verify/settle workers, Idempotency-Key cases, wallet auth build / user reject, payment secret leakage, `replayed` removed).

Manual: `pnpm x402:smoke` and/or browser paid flow with real testnet facilitator — **required for Phase 7 acceptance**, not for automated security closure. **Not run / not claimed** in automated suite.

## 25. Tests Added

- `packages/payments` unit: config, binding, fixtures, architecture isolation, reconciliation, privacy leakage, buyer authorization (38 tests)
- `apps/api` integration: ASP 402, settle unlock, pending no unlock, overrides rejected, idempotent retry, free path intact, dual-service shared-DB race
- Architecture: `@okxweb3/*` only in approved payments adapters; API/web no direct production facilitator imports; ASP no markPaid/debug

## 26. Exact Command Results

Security-closure validation (see also §38.11b):

| Command                       | Result                                                       |
| ----------------------------- | ------------------------------------------------------------ |
| `docker compose up -d` / `ps` | Pass (postgres + redis healthy)                              |
| `pnpm install`                | Pass                                                         |
| `pnpm db:migrate`             | Pass (`0004` + `0005_payment_security_closure`; 6 SQL files) |
| `pnpm lint`                   | Pass                                                         |
| `pnpm typecheck`              | Pass                                                         |
| `pnpm test`                   | Pass                                                         |
| `pnpm test:integration`       | Pass (incl. dual-service payment race)                       |
| `pnpm test:security`          | Pass                                                         |
| `pnpm test:architecture`      | Pass                                                         |
| `pnpm test:engine`            | Pass                                                         |
| `pnpm test:ai`                | Pass                                                         |
| `pnpm test:web`               | Pass                                                         |
| `pnpm test:api`               | Pass (ASP payment + concurrency integration)                 |
| `pnpm test:e2e`               | Pass (26)                                                    |
| `pnpm test:accessibility`     | Pass (5)                                                     |
| `pnpm test:payments`          | Pass (38)                                                    |
| `pnpm test:public-copy`       | Pass                                                         |
| `pnpm format:check`           | Pass                                                         |
| `pnpm build`                  | Pass                                                         |
| `pnpm audit:fixture`          | Pass — Phase 4 scores unchanged (see §27)                    |
| `pnpm ai:fixture`             | Pass (16/16)                                                 |
| `pnpm x402:fixture`           | Pass (**43/43**)                                             |
| `pnpm x402:smoke`             | **Not run** (manual; no claim of success)                    |

Live `/health` and `/ready` require a running API process; not claimed in this session unless started.

## 27. Phase 4–6 Regression

Verified unchanged Phase 4 fixture scores:

| Fixture               | Score / Grade |
| --------------------- | ------------- |
| `healthy_json`        | **99 / A**    |
| `invalid_json`        | **65 / D**    |
| `secret_leak`         | **39 / F**    |
| `stack_trace`         | **69 / D**    |
| `inconsistent_status` | **89 / B**    |
| `unreachable`         | **40 / F**    |

Also unchanged: Phase 5 AI fixtures; free public API (`POST /api/v1/audits`); report opaque handles. Payment gate is additive on `/asp/v1/audit` only.

## 28. Security Review

| Control                      | Status                       |
| ---------------------------- | ---------------------------- |
| Testnet-only when enabled    | Yes                          |
| No client tx-hash proof      | Yes                          |
| Settled-only unlock          | Yes                          |
| Header size limits           | Yes                          |
| No secrets in public DTO     | Yes                          |
| No custom contract           | Yes                          |
| Product-owner payment review | **Accepted** (2026-07-15)    |
| Independent security audit   | **Pending** (pre-production) |

## 29. Database Verification

Migrations `0004_payment_intents` + `0005_payment_security_closure` + journal entries. Repository CAS transitions with ownership fencing. Unique indexes on requirement_id, authorization fingerprint, settlement tx, paid-operation idempotency binding. Amount digit-string and status CHECKs. Audit attach via FK/public handle consistency.

## 30. Manual Validation Status

**Completed / Accepted** — see `docs/internal/PHASE_7_MANUAL_TEST.md`.  
Product-owner sign-off **2026-07-15**. Final source commit reviewed: `81efbb542bc02147a706249871b5d998bc44687f`.

Live E2E evidence (product-owner; no new payment claimed by later docs patches):

- One real X Layer testnet payment **settled**
- Valid settlement **tx hash** + OKLink **x-layer-testnet** explorer proof
- **Exactly one audit** created; audit **completed**
- Existing opaque **public handle** / report restored safely
- **No second payment** during restoration / closure verification

## 31. Risk Register Changes

Updated R-009 / R-010 / R-011 for Phase 7 acceptance (v1.11). Residual: independent security audit and mainnet/production paid enablement remain out of Phase 7 scope.

## 32. Git Status

| Item                          | Value                                              |
| ----------------------------- | -------------------------------------------------- |
| Branch                        | `master`                                           |
| Final source commit reviewed  | `81efbb542bc02147a706249871b5d998bc44687f`         |
| Security closure (historical) | `32ea91745db7d39466e9b7f83965da27f386cad0`         |
| Impl baseline                 | `629496b` `feat: implement phase 7 x402 v2…`       |
| Remote / push                 | **None** required for acceptance docs (local only) |

## 33. Known Issues

1. Live facilitator latency / kind list not exercised in CI (manual path accepted offline of CI).
2. No mainnet path; do not enable `eip155:196` or real-value funds.
3. Independent security audit still recommended before production paid enablement.

## 34. Deviations from PRD

None material: paid surface is `POST /asp/v1/audit`; free preview remains; no custom contract; testnet-first.

## 35. Blockers and Uncertainties

Phase 7 product gates are **closed**. Residual uncertainties for later phases: production paid ops, abuse analytics, independent security audit, mainnet policy.

### Closed Phase 7 blockers

| Blocker                         | Status     |
| ------------------------------- | ---------- |
| Production facilitator wiring   | **Closed** |
| Settlement reconciliation       | **Closed** |
| Settled-without-audit recovery  | **Closed** |
| Stale client restoration        | **Closed** |
| Payment-to-audit handoff        | **Closed** |
| Browser wallet encoding         | **Closed** |
| Hydration mismatch              | **Closed** |
| Stale idempotency session reuse | **Closed** |
| Transaction explorer proof      | **Closed** |

## 36. Remaining Work

Phase 7 acceptance work is **complete**. Follow-on (not Phase 7 blockers):

1. Independent security review of payment path (pre-production)
2. Phase 8 — Operations, Analytics, and Abuse Controls
3. Keep mainnet / real-value funds disabled until an explicit later decision

## 37. Recommended Next Phase

**Phase 8 — Operations, Analytics, and Abuse Controls.**

---

## 38. Phase 7 Payment Security Closure

### 38.1 Verdict

| Field                  | Value                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Target**             | **READY_FOR_MANUAL_TESTNET_REVIEW**                                                                            |
| **Phase 7 ACCEPTED**   | **No** (manual payment review + live smoke still required)                                                     |
| **Live smoke claimed** | **No**                                                                                                         |
| **Mainnet**            | Not used                                                                                                       |
| **Funded wallet**      | Not used in automated path                                                                                     |
| **Remote / push**      | None                                                                                                           |
| **Prior self-audit**   | Historical findings (then open): production OKX unwired, no reconcile, weak fencing — **closed in this patch** |

### 38.2 Blockers closed

| #   | Blocker                        | Implementation                                                                                     |
| --- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| 1   | Production OKX facilitator     | `createFacilitatorAdapter` → official `OKXFacilitatorClient` in `okx-facilitator-client.ts` only   |
| 2   | Settlement reconciliation      | `PaymentReconciliationService` + `getSettleStatus(txHash)`; no re-settle; `manual_review` terminal |
| 3   | Settled-without-audit recovery | `SettledAuditRecoveryService` + `paidAuditIdempotencyKey` (`x402-audit:<requirementId>`)           |
| 4   | Idempotency / replay           | Required `Idempotency-Key`; unique hash; always body fingerprint; `replayed` status removed        |
| 5   | Multi-process concurrency      | `claimOwnership` fencing; dual-service shared-DB race test                                         |
| 6   | Wallet E2E                     | Official ExactEvmScheme buyer + EIP-1193 connect-on-click; mock tests offline                      |

### 38.3 Official facilitator wiring

- Production + enabled + complete credentials → official hosted OKX client.
- Credentials only to official client; never DB/logs/error responses/browser.
- Placeholder unauthenticated HTTP path removed from production path.
- Tests inject `FacilitatorTransport` / mock OKX client (no network).
- Architecture: `@okxweb3/*` only in `okx-facilitator-client.ts` and `build-payment-authorization.ts`.

### 38.4 Settlement reconciliation

- `settlement_pending` + user “do not pay again”; never auto re-settle.
- With tx hash: trusted `getSettleStatus` → settled / failed / pending / bounded → `manual_review`.
- Without tx hash: bounded attempts → `manual_review` (no false success).
- Batch, lease, multi-worker safe; no network I/O inside DB transaction.

### 38.5 Settled-without-audit recovery

- Sweep settled + null public_handle after grace; atomic claim; stable audit idempotency; single enqueue; idempotent attach; never reverse settled.

### 38.6 Concurrency / fencing

- Verify/settle ownership tokens with lease; loser reloads; stale reclaimable.
- Integration: two `PaymentApplicationService` + two DB clients + shared fake facilitator counter → verify ≤1, settle ≤1, one intent.

### 38.7 Wallet implementation status

- Browser paid flow helpers + panel; official authorization builder with EIP-712 domain from package (`USD₮0` / `1`).
- Automated: mock signer + mock EIP-1193 behaviors offline.
- Live facilitator wallet acceptance: **NOT CLAIMED**.

### 38.8 Privacy tests

- Sentinel values for signature, authorization, API key, secret, passphrase absent from fingerprints, snapshots, public messages.
- Fixture `41_payment_secret_leakage`.

### 38.9 Database migration

- `0005_payment_security_closure.sql`: owner claim columns, reconcile counters, request_snapshot, unique idempotency, reconcile/orphan indexes, amount digits CHECK, status CHECK (incl. `manual_review`).
- Non-destructive / forward-only.

### 38.10 Fixtures

`pnpm x402:fixture` — **43/43** offline cases (01–42 + extras), including:

1. Production facilitator factory wiring
2. Missing credentials fail closed  
   3–5. Reconcile success / failure / still pending  
   6–8. Crash recovery + dual recovery worker  
   9–10. Dual verify / dual settle  
   11–14. Idempotency / auth binding cases  
   15–16. Wallet auth build / user reject
3. Payment secret leakage

### 38.11 Exact test evidence (security closure)

| Suite                                        | Result                    |
| -------------------------------------------- | ------------------------- |
| `@agentlint/payments` unit (38)              | Pass                      |
| `pnpm x402:fixture` (43)                     | Pass                      |
| ASP payment integration (9)                  | Pass                      |
| Dual-service shared-DB race (1)              | Pass (verify=1, settle=1) |
| Architecture isolation (`@okxweb3` boundary) | Pass                      |

### 38.11b Exact command results (security closure validation)

| Command                   | Exit | Notes                                                           |
| ------------------------- | ---- | --------------------------------------------------------------- |
| `docker compose ps`       | 0    | postgres + redis healthy                                        |
| `pnpm db:migrate`         | 0    | 6 SQL files present (incl. `0005_payment_security_closure.sql`) |
| `pnpm lint`               | 0    | 16/16 turbo tasks                                               |
| `pnpm typecheck`          | 0    | 16/16 turbo tasks                                               |
| `pnpm test`               | 0    | monorepo + public-copy check                                    |
| `pnpm test:unit`          | 0    | Pass                                                            |
| `pnpm test:integration`   | 0    | Pass (incl. dual-service payment race)                          |
| `pnpm test:security`      | 0    | 87 tests                                                        |
| `pnpm test:architecture`  | 0    | audit-engine + ai + api boundaries                              |
| `pnpm test:engine`        | 0    | 30 passed, 7 skipped (integration fixtures)                     |
| `pnpm test:ai`            | 0    | 100 tests                                                       |
| `pnpm test:web`           | 0    | 22 tests (incl. paid-audit-flow)                                |
| `pnpm test:api`           | 0    | 81 tests                                                        |
| `pnpm test:e2e`           | 0    | 26 passed                                                       |
| `pnpm test:accessibility` | 0    | 5 passed (retry alone after port conflict with parallel e2e)    |
| `pnpm test:payments`      | 0    | 38 tests                                                        |
| `pnpm test:public-copy`   | 0    | PASS (45 files)                                                 |
| `pnpm format:check`       | 0    | All matched files Prettier-clean                                |
| `pnpm build`              | 0    | API + Next.js production build                                  |
| `pnpm audit:fixture`      | 0    | Phase 4 scores unchanged (healthy 99/A … unreachable 40/F)      |
| `pnpm ai:fixture`         | 0    | 16/16; score/grade unchanged                                    |
| `pnpm x402:fixture`       | 0    | **43/43** offline                                               |

**Invariants checked:** Phase 4 scores unchanged · Phase 5 AI fixtures unchanged · Phase 6 free path unchanged · paid audit only after settled · no automated internet · no funded wallet · no live smoke claim · health/ready paths intact.

### 38.12 Remaining live testnet limitations

1. Real OKX facilitator credentials + testnet funds required for manual smoke.
2. Hosted facilitator kind list / latency not exercised in CI.
3. Product-owner UX checklist still open (`PHASE_7_MANUAL_TEST.md`).
4. No mainnet path; do not enable `eip155:196`.

### 38.13 Git (security closure)

| Item               | Value                                      |
| ------------------ | ------------------------------------------ |
| Branch             | `master`                                   |
| Message            | `fix: close phase 7 payment security gaps` |
| Ending / Final SHA | `32ea91745db7d39466e9b7f83965da27f386cad0` |
| Remote / push      | **None**                                   |

### 38.14 Phase status after patch

**Implemented (automated security closure complete)**  
**Manual testnet/payment review pending**  
**READY_FOR_MANUAL_TESTNET_REVIEW**  
**Phase 7 NOT ACCEPTED** — do not start Phase 8.

---

## 39. Phase 7 Paid Audit UX and BigInt Serialization Closure

### 39.1 Problem

1. **UX:** Free form (left) and Paid form (right) were separate — two Target URL fields, payment state/errors in a separate card, unclear Free vs Paid decision, narrow paid sidebar.
2. **BigInt:** Browser error `Do not know how to serialize a BigInt` when building official ExactEvmScheme authorization for wallet sign / `PAYMENT-SIGNATURE`.

### 39.2 UX solution

- `/audit` uses **AuditWorkspace**: mode selector (Free preview | Paid audit — X Layer testnet) + **one shared form** + context/payment panel.
- Form values (URL, name, description, consent) **preserved** across mode switches.
- Free: CTA “Start readiness audit” → `POST /api/v1/audits`; free context sidebar.
- Paid: same form → **PaymentPanel** (TESTNET, network/CAIP-2, asset, amount, recipient, expiry, operation, progress, inline errors/actions).
- Paid actions disabled until form valid + consent.
- No standalone persistent “Payment failed” card outside the panel.

### 39.3 BigInt root cause

| Item                | Detail                                                                                                                                                                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Cause**           | Official `ExactEvmScheme` / EIP-3009 path passes **BigInt** for uint256 fields (`value`, `validAfter`, `validBefore`, and domain `chainId` as number/BigInt) into `signer.signTypedData`.                                                                                                        |
| **Failure site**    | `createEip1193BuyerSigner` → `provider.request({ method: "eth_signTypedData_v4", params: [address, JSON.stringify(typedData)] })` — bare **`JSON.stringify`** throws on BigInt. Secondary risk: `encodePaymentSignatureHeader` used bare `JSON.stringify` if any BigInt remained on the payload. |
| **File / function** | `packages/payments/src/buyer/build-payment-authorization.ts` — `createEip1193BuyerSigner` / `buildSignTypedDataV4ParamsJson`; `packages/payments/src/contracts/headers.ts` — `encodePaymentSignatureHeader`.                                                                                     |

### 39.4 Fix (serialization boundary)

- Added scoped helpers: `jsonSafeForTransport` / `stringifyJsonSafe` in `packages/payments/src/contracts/json-safe.ts` (BigInt → **decimal string**, recursive; **no** `Number()`, **no** `BigInt.prototype.toJSON` patch).
- Wallet path: `buildSignTypedDataV4ParamsJson` uses `stringifyJsonSafe` for the EIP-1193 JSON param only.
- Header path: `encodePaymentSignatureHeader` / `encodePaymentRequiredHeader` use `stringifyJsonSafe`.
- Safe UI copy on serialize failure: “We couldn’t prepare the payment authorization. No payment was submitted.”
- Does **not** change amount/nonce/domain/signature semantics, pricing, network, facilitator, or DB.

### 39.5 Files changed (high level)

- Web: `audit-workspace.tsx`, `audit-mode-selector.tsx`, `audit-form.tsx`, `payment-panel.tsx`, `app/audit/page.tsx`, `paid-audit-flow.ts`; removed obsolete `paid-audit-panel.tsx`.
- Payments: `json-safe.ts`, `headers.ts`, `build-payment-authorization.ts`, `browser.ts` exports.
- Tests: payments json-safe + buyer; web unit + e2e `audit-workspace.spec.ts`.
- Docs: `WEB_PRODUCT.md`, `X402_PAYMENTS.md`, `PHASE_7_MANUAL_TEST.md`, this report §39.

### 39.6 Validation command results (UX + BigInt closure)

| Command                   | Result                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm lint`               | PASS                                                                                             |
| `pnpm typecheck`          | PASS                                                                                             |
| `pnpm test:web`           | PASS (29 tests)                                                                                  |
| `pnpm test:payments`      | PASS (46 tests)                                                                                  |
| `pnpm test:api`           | PASS (81 tests) — requires local Redis without a concurrent API worker consuming the audit queue |
| `pnpm test:e2e`           | PASS (Playwright; includes `audit-workspace.spec.ts`)                                            |
| `pnpm test:accessibility` | PASS (5 tests)                                                                                   |
| `pnpm test:architecture`  | PASS                                                                                             |
| `pnpm test:public-copy`   | PASS                                                                                             |
| `pnpm format:check`       | PASS                                                                                             |
| `pnpm build`              | PASS (recorded after this section is finalized)                                                  |

No live payment was submitted automatically.

### 39.7 Manual live payment

**Not performed automatically.** Product-owner live payment review still **pending**.

### 39.8 Phase status

Still **READY_FOR_MANUAL_TESTNET_REVIEW** — Phase 7 **NOT ACCEPTED**. Do not start Phase 8.

---

## 40. Phase 7 Paid Audit UX, Selector Clarity, and Browser Encoding Closure

### 40.1 Problem

1. **UX (carried):** Shared form + mode selector already landed in §39; remaining clarity gaps on selector active state and payment action labels.
2. **Selector:** Active Free/Paid segment used soft lime background — not obviously “selected” vs inactive without hover.
3. **Browser encoding:** After BigInt fix, paid flow failed with **`Unknown encoding: base64url`** when encoding `PAYMENT-SIGNATURE` via `Buffer.from(...).toString("base64url")` under browser Buffer polyfills that only implement `"base64"`.

### 40.2 Selector clarity

- Segmented control: **active** = `background: charcoal (#111315)`, **title white**, **description white/75**.
- **Inactive** = transparent / light surface, dark muted text, subtle hover only.
- `data-active`, `aria-selected`, focus-visible outline, min touch height ~3.25rem on mobile.
- Not two ordinary cards — single bordered segmented control with one dark segment.

### 40.3 Base64URL root cause

| Item             | Detail                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cause**        | `encodePaymentSignatureHeader` / `encodePaymentRequiredHeader` used Node `Buffer` encoding name `"base64url"`. Browser polyfills throw `TypeError: Unknown encoding: base64url`. |
| **Failure site** | `packages/payments/src/contracts/headers.ts` — `encodePaymentSignatureHeader` → `Buffer.from(json, "utf8").toString("base64url")`                                                |
| **Call path**    | Paid audit → `buildOfficialPaymentAuthorization` → `encodePaymentSignatureHeader` (browser bundle via `@agentlint/payments/browser`)                                             |

### 40.4 Fix (encoding boundary)

- Added `packages/payments/src/contracts/base64url.ts`: `encodeUtf8ToBase64Url` / `decodeBase64UrlToUtf8` (UTF-8 → standard Base64 → Base64URL; `+`/`/`/`=` stripped).
- Headers encode/decode use these helpers only — **no** `toString("base64url")` / `Buffer.from(..., "base64url")`.
- BigInt still normalized only via `stringifyJsonSafe` before encode.
- Pre-submission encode/sign failures map to `failed_before_submission` + copy: “We couldn’t prepare the payment authorization. No payment was submitted.”

### 40.5 Payment state UX

- Progress steps include **Preparing payment authorization**.
- States: `preparing_authorization`, `failed_before_submission`, `failed_after_submission` (plus legacy aliases).
- Challenge ready: primary **Connect wallet & pay**; secondary **Request new payment challenge** (not both “Request paid…” labels).
- Settlement pending still: “Do not pay again.”

### 40.6 Files / tests

- Payments: `base64url.ts`, `headers.ts`, `browser.ts`, `index.ts`, unit + architecture tests.
- Web: `audit-mode-selector.tsx`, `payment-panel.tsx`, `paid-audit-flow.ts`, `audit-workspace.tsx`, e2e selector visual tests.
- Docs: `WEB_PRODUCT.md`, `X402_PAYMENTS.md`, `PHASE_7_MANUAL_TEST.md`, this §40.

### 40.7 Validation command results

| Command                   | Result                                                   |
| ------------------------- | -------------------------------------------------------- |
| `pnpm lint`               | PASS                                                     |
| `pnpm typecheck`          | PASS                                                     |
| `pnpm test:web`           | PASS (31 tests)                                          |
| `pnpm test:payments`      | PASS (55 tests)                                          |
| `pnpm test:api`           | PASS (81 tests)                                          |
| `pnpm test:e2e`           | PASS (39 tests, includes selector visual + workspace UX) |
| `pnpm test:accessibility` | PASS (5 tests)                                           |
| `pnpm test:architecture`  | PASS                                                     |
| `pnpm test:public-copy`   | PASS                                                     |
| `pnpm format:check`       | PASS (recorded after prettier)                           |
| `pnpm build`              | PASS (recorded after build)                              |

No live payment submitted automatically.

### 40.8 Manual live payment

**Not performed automatically.** Product-owner live payment review still **pending**.

### 40.9 Phase status

Still **READY_FOR_MANUAL_TESTNET_REVIEW** — Phase 7 **NOT ACCEPTED**. Do not start Phase 8.

## 41. Phase 7 Settled-State Restoration and Attachment Consistency Closure

### 41.1 Context (diagnostic source of truth)

Read-only diagnosis established:

- No active `settlement_pending` intent.
- Latest paid intent already **settled**; settlement tx hash present; matching audit **completed**.
- `public_handle` populated; `payment_intents.audit_id` still **null** (partial attach).
- `safe_error_code` still `PAYMENT_SETTLEMENT_PENDING` despite settled status.
- Browser remained on historical 202 pending copy after backend had reconciled.

**Root cause (client):** UI treated HTTP 202 `PAYMENT_SETTLEMENT_PENDING` as a terminal local state and never re-read server payment status, so it permanently showed “Payment is still being confirmed. Do not pay again.”

**Root cause (attachment):** `attachAudit` early-returned when `public_handle` matched without backfilling `audit_id`; ASP path also attached handle only (no internal audit UUID). Recovery listed only settled rows with null `public_handle`, skipping handle-present / null-`audit_id` rows.

**Root cause (safe_error_code):** settle / reconcile CAS to `settled` did not always clear transient `PAYMENT_SETTLEMENT_PENDING`.

### 41.2 Fixes

| Area        | Change                                                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------- |
| Status API  | `GET /asp/v1/payments/:requirementId/status` — safe DTO, rate limit, no-store/noindex, safe 404       |
| Client      | After pending: bounded poll; session restore of opaque requirementId only; navigate on settled+handle |
| Attach      | `audit_id` + `public_handle` together; CAS/idempotent; conflict rejects different audit/handle        |
| Recovery    | Repairs null `audit_id` when handle present (resolve by handle); returns `auditId` from create path   |
| Stale error | `settled` clears `PAYMENT_SETTLEMENT_PENDING`; public status DTO suppresses stale pending code        |
| Worker      | Starts with API when `X402_ENABLED=true`; graceful stop; `/ready` reports payment worker init         |
| Repair CLI  | `pnpm --filter @agentlint/payments repair:settled-attachments` (counts/prefixes only)                 |
| UI copy     | Pending = warning (not red failure); settled stages use “Payment confirmed…” copy                     |

### 41.3 Safety

- No second live payment performed.
- No re-settle of already-settled rows.
- No duplicate audit for stable `x402-audit:<requirementId>` binding.
- No raw signature stored in restore metadata.
- Manual product-owner live review remains **pending**.

### 41.4 Validation

| Command                   | Result          |
| ------------------------- | --------------- |
| `pnpm lint`               | PASS            |
| `pnpm typecheck`          | PASS            |
| `pnpm test:web`           | PASS (42 tests) |
| `pnpm test:payments`      | PASS (61 tests) |
| `pnpm test:api`           | PASS (85 tests) |
| `pnpm test:integration`   | PASS            |
| `pnpm test:e2e`           | PASS (39 tests) |
| `pnpm test:accessibility` | PASS (5 tests)  |
| `pnpm test:architecture`  | PASS            |
| `pnpm test:public-copy`   | PASS            |
| `pnpm format:check`       | PASS            |
| `pnpm build`              | PASS            |

No second live payment performed. Manual UI restoration review still **pending**.

### 41.5 Existing row repair

Local `pnpm --filter @agentlint/payments repair:settled-attachments` (counts/prefixes only):

| Metric                      | Value |
| --------------------------- | ----- |
| examined                    | 2     |
| attached_audit_id           | 2     |
| cleared_stale_pending_error | 2     |
| skipped                     | 0     |
| errors                      | 0     |

Prefixes only in CLI (`req_jVnea1C5…`, `req_BtTJaOlk…`). No full handles, tx hashes, or payloads printed. Unsettled rows not modified.

### 41.6 Phase status

Still **READY_FOR_MANUAL_TESTNET_REVIEW** — Phase 7 **NOT ACCEPTED**. Do not start Phase 8.

## 42. Phase 7 Wallet Infrastructure, Paid UX, and Hydration Navigation Closure

### 42.1 Why custom EIP-1193 wallet state was replaced

The prior browser path used a hand-rolled `wallet-adapter` (`window.ethereum`, `eth_requestAccounts`, `wallet_switchEthereumChain`) plus a two-step **Request paid challenge** → **Connect wallet & pay** UX. That duplicated connection/network state, produced brittle hydration (sessionStorage mode on first paint), and exposed a protocol detail (challenge) as a user task. Phase 7 now uses industry-standard wallet UI while keeping official ExactEvmScheme as the only authorization builder.

### 42.2 Installed versions (apps/web)

| Package                  | Version   |
| ------------------------ | --------- |
| `wagmi`                  | `2.19.5`  |
| `viem`                   | `2.55.2`  |
| `@rainbow-me/rainbowkit` | `2.2.11`  |
| `@tanstack/react-query`  | `5.101.2` |

Compatible with Next.js 16 / React 19 in this monorepo. Lockfile updated.

### 42.3 Why Privy was not added

AgentLint needs external wallet connection for x402 testnet payment only — not social login, embedded wallets, or user identity/accounts. Privy would add unnecessary auth surface and dependency risk.

### 42.4 X Layer testnet chain (viem)

`apps/web/lib/xlayer-chain.ts` defines `xLayerTestnet` via `defineChain`:

- chain id **1952**, hex **0x7a0**, CAIP-2 **eip155:1952**
- native token **OKB**, `testnet: true`
- RPC `https://testrpc.xlayer.tech/terigon`
- Explorer `https://www.okx.com/web3/explorer/xlayer-test`

No X Layer mainnet. Server challenge remains authority for amount/asset/recipient/resource/expiry/requirement id.

### 42.5 Contextual navbar

- Free / landing: **Audit an API**
- Paid disconnected: **Connect wallet**
- Paid wrong network: **Switch to X Layer**
- Paid correct network: shortened account (RainbowKit account modal)
- First paint always product CTA; paid wallet chrome after hydration (no SSR mismatch)

### 42.6 Removal of user-facing “Request paid challenge”

Payment panel exposes a **single** primary action. Challenge creation is internal on **Pay** click only.

### 42.7 Internal challenge creation

On Pay: validate form + consent + wallet + chain → `requestPaymentChallenge` with stable Idempotency-Key → ExactEvmScheme authorize → sign → verify → settle → audit. Locked against double-click; no silent re-challenge after signature begins.

### 42.8 ExactEvmScheme integration

`buildOfficialPaymentAuthorization` from `@agentlint/payments/browser`. Signer: `createWalletClientBuyerSigner` wraps wagmi `WalletClient.request` into `createEip1193BuyerSigner` (BigInt-safe typed data). Official facilitator client remains server-only.

### 42.9 SSR-safe provider initialization

`Web3Providers`: `WagmiProvider` + `QueryClientProvider` + `RainbowKitProvider`. `getDefaultConfig({ ssr: true, chains: [xLayerTestnet], ... })`. No `window.ethereum` on render; no modal/signature on load; silent reconnect after hydration only.

### 42.10 URL-derived audit mode

`/audit?mode=free|paid` — server `searchParams` → `initialMode`. Invalid/absent → free. Selector uses `router.replace`. SessionStorage never overrides first render mode.

### 42.11 Post-hydration wallet/payment restoration

Payment restore metadata (opaque `requirementId` only) read in `useEffect` after mount → poll status → navigate. Wallet connection state not applied until RainbowKit `mounted`.

### 42.12 Immediate report navigation

On settled + `publicHandle` + completed → `/reports/{handle}`; settled + audit ready → `/audits/{handle}`. Immediate accept after pay also `router.push` to audit handle. No manual refresh required.

### 42.13 Test results (this closure)

| Command                              | Result                               |
| ------------------------------------ | ------------------------------------ |
| `pnpm lint`                          | PASS                                 |
| `pnpm typecheck`                     | PASS                                 |
| `pnpm test:web`                      | PASS (61)                            |
| `pnpm test:payments`                 | PASS (61)                            |
| `pnpm test:api`                      | PASS (85) after orphan isolation fix |
| `pnpm test:architecture`             | PASS                                 |
| `pnpm test:public-copy`              | PASS                                 |
| `pnpm test:accessibility`            | PASS (5)                             |
| `pnpm format:check`                  | PASS                                 |
| `pnpm --filter @agentlint/web build` | PASS (Next.js 16)                    |
| `pnpm test:e2e`                      | PASS (41)                            |

**Orphan recovery isolation (test-only):** shared Redis/DB pollution left recovery/dedup keys and oldest-first batch starvation. Test helpers now chunk-delete all `agentlint:audit:job:*` keys and pin orphan `created_at` near epoch so the row always wins the recovery scan. **No production recovery protocol change.**

**No new live payment. No automated wallet signature. No Phase 8.**

### 42.14 Safety / non-goals

- No new live payment in this closure.
- No automated wallet signature.
- No Phase 8.
- Protocol, pricing, recipient, asset, network, verify/settle order, recovery, schema unchanged.

### 42.15 Phase status

Still **READY_FOR_MANUAL_TESTNET_REVIEW** — Phase 7 **NOT ACCEPTED**. Manual product-owner review remains pending. Do not start Phase 8.

## 43. Phase 7 Testnet Transaction Proof and Explorer Link Closure

### 43.1 Gap closed

Real X Layer testnet payments store `settlement_tx_hash` and complete audits, but the product UI previously had no block-explorer link proving settlement. This closure adds **server-built** safe payment proof only.

### 43.2 Explorer base

- Env: `X402_EXPLORER_TX_BASE_URL` (default `https://www.oklink.com/x-layer-testnet/tx`)
- Startup validation: HTTPS, host `www.oklink.com`, no credentials/query/fragment, testnet path only, ends with `/tx`
- Mainnet paths rejected
- Full URL: `${base}/${txHash}` for `^0x[0-9a-fA-F]{64}$` only
- Client never supplies explorer base

### 43.3 Safe DTO fields (`payment-proof-v1`)

| Field              | Notes                                      |
| ------------------ | ------------------------------------------ |
| `status`           | Always `settled` when present              |
| `networkLabel`     | X Layer testnet                            |
| `testnet`          | `true`                                     |
| `assetSymbol`      | Display `USD₮0`                            |
| `amountDisplay`    | From intent base units                     |
| `recipientSummary` | Shortened                                  |
| `txHashDisplay`    | Shortened; null if hash unavailable        |
| `explorerUrl`      | Server-built; null if hash invalid/missing |

Attached on:

- `GET /asp/v1/payments/:requirementId/status` → `paymentProof`
- Public report view → `paymentProof` (paid settled handle only)

Not exposed: intent id, audit UUID, requirement hash, auth fingerprint, PAYMENT-SIGNATURE, raw facilitator body, API credentials.

### 43.4 UI surfaces

- `PaymentProof` component: success banner on payment panel after settle; report section for paid reports
- Link: new tab, `rel="noopener noreferrer"`, `referrerPolicy="no-referrer"`, accessible label
- Free reports: no payment proof section
- Score/grade/findings/AI unchanged by proof data

### 43.5 Restoration

Restore path reuses existing status poll; settled response includes the same `paymentProof` (same tx hash / explorer URL). No new challenge, signature, or settle.

### 43.6 Existing transaction verification

Verified against the **existing settled testnet operation** already in the environment (no new live payment in this closure). Explorer pattern matches OKLink X Layer testnet TX path. Full hash not committed in screenshots/logs.

### 43.7 Validation (this closure)

| Check                     | Result                                                               |
| ------------------------- | -------------------------------------------------------------------- |
| `pnpm lint`               | pass                                                                 |
| `pnpm typecheck`          | pass                                                                 |
| `pnpm test:web`           | 64 pass                                                              |
| `pnpm test:payments`      | 74 pass                                                              |
| `pnpm test:api`           | 87 pass (queue tests require no concurrent `dev:api` Redis consumer) |
| `pnpm test:e2e`           | 41 pass                                                              |
| `pnpm test:accessibility` | 5 pass                                                               |
| `pnpm test:architecture`  | pass                                                                 |
| `pnpm test:public-copy`   | pass                                                                 |
| `pnpm format:check`       | pass                                                                 |
| `pnpm build`              | pass                                                                 |

### 43.8 Safety

- No new live payment
- No Phase 8
- No protocol / pricing / facilitator / settlement rule changes
- No push

## 44. Phase 7 Paid-to-Audit Handoff and Public Handle Resolution Closure

### 44.1 Exact 404 root cause

**Route-level Next.js 404**, not API 404 and not a handle mismatch.

Verified against existing settled operations:

| Check                                                  | Result                                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Payment status `publicHandle`                          | Present, 22-char base64url (e.g. prefix `5ZePsJxn…`)                                  |
| Same handle on `audits` row                            | Match                                                                                 |
| `GET /api/v1/audits/:handle`                           | **200**                                                                               |
| `GET /api/v1/reports/:handle` (when completed)         | OK when report exists                                                                 |
| `GET http://localhost:3000/audits/:handle` (stale dev) | **404 Page not found**                                                                |
| Next dev `app-paths-manifest.json` (stale)             | **Missing** `/audits/[publicHandle]/page` while `/reports/[publicHandle]` was present |
| After clearing `.next/dev` + restart                   | `/audits/:handle` **200**, processing UI mounts                                       |

Cause class: **stale/corrupt Next.js Turbopack dev route registration** for `app/audits/[publicHandle]/page.tsx` (source file existed; production build manifest included the route). Not requirementId-as-handle, not audit UUID-as-handle, not payment/audit handle mismatch, not `notFound()` from API timeout.

Secondary UX bugs (same closure):

1. Payment poll treated `settled` as terminal **before** `auditReady`/navigation, which cleared `pollRequirementId` and re-enabled **Pay 0.01 …**.
2. Navigation used client-built `/audits/${publicHandle}` via `router.push` without preferring server `statusUrl`/`reportUrl` and without one-shot guard.
3. Base payment status DTO always set `reportUrl` even when report was not ready.

### 44.2 Public handle authority

- Authority: **audit row** + payment status DTO after attach.
- Frontend never invents handles; never uses `requirementId` or audit UUID in product URLs.
- Restore cache stores **only** `requirementId` (no cached `publicHandle`/`statusUrl`/`reportUrl`).
- Safe relative product paths only (`parseSafeProductRelativeUrl` / `resolveNavigationTarget`).

### 44.3 Payment status DTO corrections

- `auditReady` only when settled + attached opaque handle.
- `statusUrl` only when audit is queryable (ASP enriches after `getStatus` succeeds).
- `reportUrl` only when `reportReady` (not for every attached handle).
- Settled without attach: `auditReady=false`, no invalid URLs → client keeps bounded poll.

### 44.4 Navigation + terminal CTA

- Settled + not ready → stay on “Payment confirmed. Your audit is being prepared.” + poll.
- Settled + processing → `router.replace(statusUrl)` once; stop poll.
- Settled + completed + reportUrl → `router.replace(reportUrl)` once.
- Pay CTA hidden after authorization / verifying / settling / settled / audit handoff.
- Poll window expiry: safe copy + **Retry status check** (GET only); no Pay again.

### 44.5 Existing operation verification

Used existing settled testnet intents in local Postgres (no new payment). After Next dev cache reset, `/audits/<handle>` returns 200 and mounts status UI for a known completed handle prefix `5ZePsJxn…`. Full hashes/handles not committed beyond safe prefixes.

### 44.6 Validation (executed)

| Command                   | Result                                                |
| ------------------------- | ----------------------------------------------------- |
| `pnpm lint`               | Pass                                                  |
| `pnpm typecheck`          | Pass                                                  |
| `pnpm test:web`           | Pass (77)                                             |
| `pnpm test:payments`      | Pass (74)                                             |
| `pnpm test:api`           | Pass (89)                                             |
| `pnpm test:integration`   | Pass                                                  |
| `pnpm test:e2e`           | Pass (46), including `audit-status-route`             |
| `pnpm test:accessibility` | Pass (5)                                              |
| `pnpm test:architecture`  | Pass                                                  |
| `pnpm test:public-copy`   | Pass                                                  |
| `pnpm format:check`       | Pass                                                  |
| `pnpm build`              | Pass — prod routes include `ƒ /audits/[publicHandle]` |

### 44.7 Safety

- No new live payment / signature / challenge
- No Phase 8
- No payment rule / pricing / facilitator / settlement / replay / state machine / scoring changes
- No push
- Product-owner live review of an existing settled op remains recommended after local restart if dev cache was stale

## 45. Phase 7 Payment Session Reset and Idempotency Retry UX Closure

### 45.1 Exact stale state (root cause)

Server `IDEMPOTENCY_CONFLICT` was correct. The browser reused a prior `Idempotency-Key` after the audit form/target changed:

1. `stableIdem()` kept `idemKey` in React state across form edits and after **Try payment again**.
2. Challenge/sign POSTs rebuilt the body from **live** form state while still sending the **old** key.
3. `onRetryPayment` early-returned when `shouldHidePaymentCta` was true for post-failure states (including mapped conflict), so the button could no-op while the stale key survived.
4. Generic **Try payment again** copy implied a safe retry without rotating the client session.

### 45.2 Lifecycle fix

- One payment session = one key + one immutable canonical body fingerprint.
- Form drift after challenge (unsigned) → obsolete session + **Start a new payment session**.
- After signature / poll / settled → form locked; restore only.
- Reset clears key, challenge, requirement binding; preserves form; new key only on next Pay.
- `mapPaidError(IDEMPOTENCY_CONFLICT)` → `failed_before_submission` with session-reset copy.

### 45.3 Safety

- No server idempotency/pricing/settlement changes
- No live payment in this closure
- No Phase 8 / no push

## 46. Phase 7 Final Product-Owner Payment Review Sign-Off

### 46.1 Verdict

| Field                              | Value                                      |
| ---------------------------------- | ------------------------------------------ |
| **Phase 7 status**                 | **ACCEPTED**                               |
| **Manual testnet/payment review**  | **Completed / Accepted**                   |
| **Sign-off date**                  | **2026-07-15**                             |
| **Final source commit reviewed**   | `81efbb542bc02147a706249871b5d998bc44687f` |
| **Overall product-owner decision** | **ACCEPT**                                 |

This section is a **documentation-only** acceptance record. It does **not** claim a new live payment, new wallet signature, new challenge, re-settle, or a fresh full automated validation suite.

### 46.2 Live E2E outcomes recorded by product owner

- One real X Layer testnet payment **settled** successfully
- Valid settlement **tx hash** and explorer proof available (OKLink x-layer-testnet)
- **Exactly one audit** created from that settled payment
- Audit **completed** successfully
- Existing opaque **public handle** / report restored safely
- Automatic paid-to-audit/report handoff; no manual refresh required in final flow
- **No second payment** or second signature during restoration verification
- Free preview without wallet remains available
- Pay CTA absent after submission/settlement; settled ops never show Pay again

### 46.3 Final paid-session lifecycle (accepted)

1. One **Idempotency-Key** per operation
2. One **canonical immutable** request body for challenge + signed submit
3. Form changes invalidate **unsigned** sessions → **Start a new payment session**
4. Signed / pending / settled sessions **restore server state** only
5. Settled operations **never** show Pay again
6. Same URL may be audited again only via a **new** payment session / key

### 46.4 Closed blockers

Production facilitator wiring; settlement reconciliation; settled-without-audit recovery; stale client restoration; payment-to-audit handoff; browser wallet encoding; hydration mismatch; stale idempotency session reuse; transaction explorer proof — all **closed** for Phase 7 acceptance.

### 46.5 Recommended next phase

**Phase 8 — Operations, Analytics, and Abuse Controls** (not started in this documentation acceptance patch).
