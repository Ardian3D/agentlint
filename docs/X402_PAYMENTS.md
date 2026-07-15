# x402 V2 Payments (Phase 7 — X Layer Testnet)

## Status

Phase 7 implements **testnet-only** x402 V2 payment gating for the PRD paid A2MCP endpoint.

- **Protocol:** x402 **V2** (`x402Version = 2`)
- **Network:** X Layer testnet `eip155:1952` (chain ID **1952**)
- **Default:** `X402_ENABLED=false`
- **No custom smart contracts** (ADR-003)
- **No mainnet** while Phase 7 paid mode is enabled
- **Security closure:** automated payment security gaps closed (historical readiness gate)
- **Manual testnet/payment review:** **Completed / Accepted** (product-owner sign-off **2026-07-15**)
- **Phase 7 status:** **ACCEPTED**
- **Final source commit reviewed:** `81efbb542bc02147a706249871b5d998bc44687f`
- **Live E2E (product-owner):** one real X Layer testnet payment settled; settlement tx + explorer proof available; exactly one audit created and completed; opaque handle restored; no second payment during restoration verification

Compatibility assessment: `docs/internal/PHASE_7_X402_XLAYER_COMPATIBILITY.md` → **SUPPORTED**.

## PRD paywall surface

| Route                               | Role                                       |
| ----------------------------------- | ------------------------------------------ |
| **`POST /asp/v1/audit`**            | **Paid** resource (HTTP 402 until settled) |
| `POST /api/v1/audits`               | Phase 6 free/preview public create path    |
| `GET /api/v1/audits/:publicHandle`  | Status (not paywalled)                     |
| `GET /api/v1/reports/:publicHandle` | Report read (not paywalled)                |

Payment does **not** change deterministic scores, findings, or AI enrichment content.

## Flow

1. Client calls `POST /asp/v1/audit` with **required** `Idempotency-Key` and without `PAYMENT-SIGNATURE`.
2. Server returns **HTTP 402** with:
   - `PAYMENT-REQUIRED` header (base64url JSON)
   - Safe JSON body (testnet labels, amount display, recipient summary, requirement id)
   - EIP-712 domain fields in `accepts[].extra` (`name`/`version` from official asset map)
3. Browser/agent builds authorization via official **ExactEvmScheme** buyer (`@agentlint/payments` buyer adapter).
   - EIP-712 signing keeps BigInt until the wallet JSON param / `PAYMENT-SIGNATURE` boundary.
   - Scoped serializer: `stringifyJsonSafe` (BigInt → decimal string). Never `Number(bigint)` or global `BigInt.prototype.toJSON`.
   - Browser-safe Base64URL: `encodeUtf8ToBase64Url` (UTF-8 → standard Base64 → Base64URL). Do **not** use Node-only `Buffer.toString("base64url")` on the client path (polyfills throw `Unknown encoding: base64url`).
4. Client retries with official **`PAYMENT-SIGNATURE`** header + same `Idempotency-Key` + same body.
5. Server claims verify/settle ownership (fencing), **verifies** via official facilitator client, then **settles**.
6. Only status **`settled`** unlocks audit prepare + enqueue (stable paid idempotency key `x402-audit:<requirementId>`).
7. Response may include `PAYMENT-RESPONSE` (no raw secrets).

## Production facilitator wiring

Production path (`NODE_ENV=production` + `X402_ENABLED=true` + complete OKX credentials):

- Creates official hosted **OKXFacilitatorClient** inside `@agentlint/payments` (`okx-facilitator-client.ts`).
- Credentials (`OKX_API_KEY`, secret, passphrase) are passed **only** to the official client.
- Express routes and `apps/web` **must not** import `@okxweb3/*`.
- Missing credentials → **fail closed** at config/startup.
- Automated tests inject offline `FacilitatorTransport` / mock OKX client — **no network**.

## Settlement reconciliation

When settle returns pending/unknown (`settlement_pending`):

- Status stays `settlement_pending`; user message: **do not pay again**.
- Background reconciler uses official **`getSettleStatus(txHash)`** (never re-settles).
- Confirmed success → CAS to `settled`; confirmed failure → `failed`; still pending → stay pending.
- No tx hash → bounded retries → `manual_review` (no false success, no auto re-pay).
- Bounded batch, lease/claim token, multi-worker safe; no DB transaction held across network I/O.

## Settled-without-audit recovery

If process crashes after `settled` before audit attach:

- Recovery sweep selects settled intents with null `public_handle` **or** null `audit_id` after a grace period.
- Atomic claim → create audit with stable `x402-audit:<requirementId>` → enqueue once → attach **both** `public_handle` and `audit_id`.
- If `public_handle` is already present but `audit_id` is null: resolve audit by handle and attach UUID only (no second audit, no re-settle).
- Does **not** re-verify or re-settle; does not reverse `settled`.
- Terminal `settled` clears stale `safe_error_code = PAYMENT_SETTLEMENT_PENDING`.

## Settled-state restoration (client)

After a historical HTTP **202** `PAYMENT_SETTLEMENT_PENDING`, the browser must not stay stuck forever:

1. Server exposes safe status: **`GET /asp/v1/payments/:requirementId/status`**
   - Rate limited, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`
   - Strict `requirementId` validation; safe **404** for unknown/malformed ids
   - DTO: schema version, requirement/payment status, testnet flag, safe error code, settlementPending, auditReady, opaque `publicHandle` + status/report URLs when ready
   - **Settled only:** optional `paymentProof` (network, TESTNET, asset, amount, shortened recipient/tx, server-built explorer URL)
   - **Never** exposes: internal intent id, audit UUID, PAYMENT-SIGNATURE, auth payload, credentials, facilitator raw body, ownership tokens, request snapshot, authorization fingerprint, raw `settlementTxHash` field name as a free-standing secret channel (full hash appears only inside allowlisted explorer URL when valid)
2. Client polls with bounded backoff after `settlement_pending` **and** after `settled` while `auditReady=false`; stops on unmount, navigation, or terminal failure statuses.
3. Polling **never** pays again, never calls settle, never creates a challenge, never asks the wallet to sign.
4. When server reports `settled` + `auditReady` + queryable handle: UI shows payment confirmed + **View transaction** (when proof has explorer URL); navigates once via relative `statusUrl` (processing) or `reportUrl` (completed + report ready).
5. `statusUrl` / `reportUrl` are **relative product paths only** (`/audits/<handle>`, `/reports/<handle>`). Emitted only when the audit row is durably queryable; `reportUrl` only when `reportReady`. Never absolute facilitator redirects.
6. Refresh restore: `sessionStorage` keeps only opaque `requirementId` + non-secret target display — **never** signatures, payment payloads, or cached `publicHandle`. Restore runs **after hydration** only. On restore, re-read server status (including payment proof) and navigate when ready.
7. No second payment, no re-sign, no re-settle on restore. Terminal Pay CTA is hidden after authorization submission.

## Settlement transaction proof (explorer)

- Config: `X402_EXPLORER_TX_BASE_URL` (default `https://www.oklink.com/x-layer-testnet/tx`).
- Validated at startup: HTTPS only, host allowlist `www.oklink.com`, no credentials/query/fragment, **testnet path only** (mainnet rejected).
- Server builds `explorerUrl = ${base}/${txHash}` only when `settlement_tx_hash` matches `^0x[0-9a-fA-F]{64}$`.
- Client never supplies explorer base or full hash for link construction.
- Settled without hash: still **Payment confirmed**; omit explorer link; log safe code `SETTLEMENT_TX_UNAVAILABLE`.
- Paid reports only: compact **Payment proof** section (does not affect score/grade/findings/AI). Free preview reports omit the section.

## Wallet stack (browser)

| Layer                      | Package                                        | Role                                                                   |
| -------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------- |
| Connect modal / account UI | `@rainbow-me/rainbowkit`                       | Wallet selection + account presentation                                |
| Account / chain / switch   | `wagmi` (`ssr: true`)                          | Connection state, reconnect, network switch                            |
| Chain primitives           | `viem`                                         | X Layer testnet (`defineChain` id **1952**, OKB, testnet RPC/explorer) |
| x402 authorization         | `@agentlint/payments/browser` + ExactEvmScheme | Official payment payload / PAYMENT-SIGNATURE only                      |

**Not used:** Privy, SIWE/SIWX, embedded wallets, custom competing EIP-1193 connection state.

**Paid UX (single primary action):** Connect wallet → Switch to X Layer testnet (if needed) → **Pay** (internal challenge on click → sign → verify → settle → audit). Challenge creation is not a user-facing step.

## Local data repair

Bounded repair (counts + prefixes only):

```bash
pnpm --filter @agentlint/payments repair:settled-attachments
```

Repairs settled rows with `public_handle` + null `audit_id`, and clears stale `PAYMENT_SETTLEMENT_PENDING` on settled rows. Does not alter unsettled/failed/manual_review rows or invent settlement success from audit rows alone.

## Concurrency / fencing

- One verification owner and one settlement owner via `owner_token` / lease.
- Loser reloads state and does not call facilitator again.
- Stale leases are reclaimable; terminal results cannot be overwritten by stale workers.
- Integration race test: two `PaymentApplicationService` instances + two DB clients + shared fake facilitator on real test Postgres.

## Idempotency and replay

- `Idempotency-Key` **required** on `POST /asp/v1/audit` (400 `IDEMPOTENCY_KEY_REQUIRED` if missing).
- DB unique on `idempotency_key_hash`.
- Same key + same body → same intent / requirement / audit / handle.
- Same key + different body → 409 `IDEMPOTENCY_CONFLICT`.
- Same authorization fingerprint on different intent → `PAYMENT_REPLAY`.
- Request fingerprint **always** compared on paid retries.
- Status `replayed` **removed** — only `settled` unlocks.

### Client payment-session lifecycle (browser)

Server rules above are authoritative and unchanged. The web client must not reuse a key after the form diverges:

1. **Before challenge:** form editable; no key retained until explicit **Pay**.
2. **On Pay:** generate one key + bind one **canonical** request body snapshot (same body for challenge POST and signed POST).
3. **Challenge open, unsigned:** form change marks session obsolete → **Start a new payment session** (clears key/challenge; preserves form; no auto wallet/challenge).
4. **Signature submitted / verifying / settlement_pending / settled:** form locked; restore status only; never rotate key or re-challenge.
5. **`IDEMPOTENCY_CONFLICT`:** treat as stale client session → reset UX (not “Try payment again” with the same key).

## Wallet E2E (browser)

- Free path remains on audit page without wallet requirement.
- Paid path: connect **on click** → chain check / switch to X Layer testnet → **Pay** (internal challenge) → official ExactEvmScheme authorization → `PAYMENT-SIGNATURE` → verify → settle → navigate to audit/report.
- Handles verifying, settlement pending, settled, failed, expired, facilitator unavailable.
- Hydration: `/audit?mode=paid` server HTML and first client paint agree on mode; wallet/account chrome appears after mount only.
- Never: seed phrase, auto-connect, log signed payload, render raw authorization, send OKX credentials to browser, accept tx hash as sole proof.
- Automated tests use mock EIP-1193 + official builder offline.
- **Live facilitator path:** product-owner manual review **Accepted** (2026-07-15) — one real X Layer testnet settlement with explorer proof. Mainnet still forbidden.

## Binding rules

Server-authoritative only:

- network / chain id
- asset contract
- integer amount (base units)
- recipient (`X402_PAY_TO`)
- resource (`/asp/v1/audit`)
- expiry / requirement id
- request body fingerprint + idempotency key

Rejected:

- client price / asset / recipient / network overrides
- raw tx hash as sole proof
- floating-point amounts
- mainnet when Phase 7 paid mode is on
- missing `Idempotency-Key`

## State machine

`required → verification_pending → verified → settlement_pending → settled`

Also: `settlement_pending → manual_review` (unresolvable settlement; no false success).

- **`verified` does not unlock**
- **`settled` unlocks** (idempotent retry returns existing settled operation)
- Terminal: `failed`, `expired`, `settled`, `manual_review`

## Config (see `.env.example`)

Required when `X402_ENABLED=true`:

- `X402_VERSION=2`
- `X402_NETWORK=eip155:1952`
- `X402_CHAIN_ID=1952`
- `X402_ASSET_ADDRESS` (official testnet USDT0)
- `X402_PRICE_BASE_UNITS` (integer string)
- `X402_PAY_TO` (or `X402_PAY_TO_ADDRESS`)
- Production: `OKX_API_KEY`, `OKX_API_SECRET` (or `OKX_SECRET_KEY`), `OKX_API_PASSPHRASE`

## Package boundary

```text
apps/api → @agentlint/payments → database payment_intents / payment_events
apps/web → @agentlint/payments buyer helpers + EIP-1193 adapter only
@okxweb3/* only in:
  packages/payments/src/x402/okx-facilitator-client.ts
  packages/payments/src/buyer/build-payment-authorization.ts
audit-engine ✗ payments
ai-enrichment ✗ payments
Express routes ✗ direct @okxweb3/*
```

## Offline fixtures

```bash
pnpm x402:fixture
pnpm test:payments
```

43 deterministic offline cases (including production wiring, reconciliation, dual workers, wallet auth, leakage). No internet, no API keys, no funded wallets.

## Optional smoke

```bash
X402_ENABLED=true X402_SMOKE_CONFIRM=YES pnpm x402:smoke
```

Not required for automated acceptance. Never claim smoke success unless actually run.

## Manual review

See `docs/internal/PHASE_7_MANUAL_TEST.md` — product-owner testnet/payment review is **Completed / Accepted** (**2026-07-15**).  
Phase 7 status: **ACCEPTED**. Final source commit reviewed: `81efbb542bc02147a706249871b5d998bc44687f`.

### Closed Phase 7 payment blockers (accepted)

| Area                            | Status                                  |
| ------------------------------- | --------------------------------------- |
| Production facilitator wiring   | **Closed** (testnet live path reviewed) |
| Settlement reconciliation       | **Closed**                              |
| Settled-without-audit recovery  | **Closed**                              |
| Stale client restoration        | **Closed**                              |
| Payment-to-audit handoff        | **Closed**                              |
| Browser wallet encoding         | **Closed**                              |
| Hydration mismatch              | **Closed**                              |
| Stale idempotency session reuse | **Closed**                              |
| Transaction explorer proof      | **Closed**                              |

## Phase 8 operational controls × payments

Operational kill switches (see `docs/OPERATIONS.md`) interact with paid flow as follows:

| Scenario                                | Behavior                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Paid intake paused **before** challenge | HTTP 503 `INTAKE_PAUSED`; no payment session; no wallet signature requested                                                              |
| Pause after challenge, before signature | Client should re-check availability; new challenges blocked; do not abandon an already-created intent mid-flight without operator review |
| Pause after signature / during settle   | Do **not** ask user to pay again; verification + reconciliation continue                                                                 |
| Settled while **execution** paused      | Keep settled state; attach/recover audit once; queue waits until `executeQueuedAudits`; UI: payment confirmed, audit delayed             |
| Global incident                         | Operator can stop new paid intake without stopping payment reconciliation workers                                                        |

Intake pause is **not** used to stop reconciliation or settled-without-audit recovery.

**Phase 8:** **ACCEPTED** (product-owner + security manual review, 2026-07-15; final accepted source `dfd0894334282e2f21109ee77000c87f270144a8`).
