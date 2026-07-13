# Phase 7 — x402 V2 / X Layer Testnet Compatibility Assessment

- **Date:** 2026-07-14
- **Starting SHA:** `f54cf94be15278c50ec567f1961c95130f8ff92e`
- **Phase:** 7 (pre-implementation gate)
- **Decision:** **SUPPORTED**

## 1. Starting condition

| Item                         | Value                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Starting SHA                 | `f54cf94be15278c50ec567f1961c95130f8ff92e`                                                                              |
| Phases 1–6                   | Accepted                                                                                                                |
| Phase 1 spike packages       | `@okxweb3/x402-express@0.1.1`, `@okxweb3/x402-core@0.1.0`, `@okxweb3/x402-evm@0.2.1`                                    |
| Phase 1 protocol version     | **x402 V2** (`x402Version = 2` exported from `@okxweb3/x402-core`)                                                      |
| Migration from Phase 1 spike | No package major migration; **security closure** wires official OKX facilitator + ExactEvmScheme buyer + reconciliation |

## 2. x402 protocol version

| Check                                | Result                                                       |
| ------------------------------------ | ------------------------------------------------------------ |
| Required version                     | V2 (Phase 7 instruction + installed SDK)                     |
| Installed `x402Version`              | `2` (compile-time constant in `@okxweb3/x402-core`)          |
| Network identifier                   | CAIP-2 (`eip155:<chainId>`)                                  |
| V2 HTTP headers (from installed SDK) | `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`  |
| Scheme                               | `exact` (ExactEvmScheme; EIP-3009 primary, Permit2 fallback) |

Sources:

- Installed package types / runtime exports (local)
- Official OKX seller SDK docs: `https://web3.okx.com/onchainos/dev-docs/payments/service-seller-sdk`

## 3. X Layer testnet

| Field                | Value                                                                          | Verification                                           |
| -------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------ |
| Chain ID             | **1952** (`0x7a0`)                                                             | `eth_chainId` via HTTPS RPC                            |
| CAIP-2               | **`eip155:1952`**                                                              | PRD §18.1 + SDK docs testnet switch                    |
| RPC URL (verified)   | `https://testrpc.xlayer.tech/terigon`                                          | HTTP 200, chainId `0x7a0`                              |
| RPC URL (verified)   | `https://xlayertestrpc.okx.com`                                                | HTTP 200, chainId `0x7a0`                              |
| Explorer             | `https://www.okx.com/web3/explorer/xlayer-test` (config default; display only) | Documented product default; not used for payment proof |
| Native gas token     | **OKB**                                                                        | Official X Layer developer docs                        |
| Network availability | Available at assessment time                                                   | Live RPC read-only checks                              |

Mainnet chain ID **196** / CAIP-2 `eip155:196` is **refused** when Phase 7 paid mode is enabled.

## 4. Payment token (testnet)

| Field                            | Value                                                                                      | Verification                            |
| -------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------- |
| Source of address                | Official `@okxweb3/x402-evm` ExactEvmScheme asset map for `eip155:1952`                    | Package source (not guessed)            |
| Contract address                 | `0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c`                                               | On-chain `eth_getCode` **has bytecode** |
| Symbol (on-chain)                | `USD₮0`                                                                                    | `eth_call` symbol                       |
| Name (on-chain)                  | `USD₮0`                                                                                    | `eth_call` name                         |
| Decimals                         | **6**                                                                                      | `eth_call` decimals + SDK map           |
| Transfer mechanism               | EIP-3009 (`transferWithAuthorization`) preferred; Permit2 + x402ExactPermit2Proxy fallback | SDK Exact scheme                        |
| Mainnet USDT0 reused on testnet? | **No** — mainnet asset `0x779d…3736` has **no code** on testnet                            | `eth_getCode`                           |

Display symbol config may use `USDT0` / `USD₮0`; **authority is contract address + decimals + integer base units**, not the display string.

## 5. Protocol contracts (not AgentLint-owned)

| Contract              | Address                                      | Testnet bytecode |
| --------------------- | -------------------------------------------- | ---------------- |
| Permit2               | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | Present          |
| x402ExactPermit2Proxy | `0x402085c248EeA27D92E8b30b2C58ed07f9E20001` | Present          |

**No custom AgentLint smart contract** (ADR-003).

## 6. Facilitator

| Check                             | Result                                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Hosted facilitator client         | `OKXFacilitatorClient` (`@okxweb3/x402-core`)                                                                  |
| Auth                              | HMAC via developer portal API key / secret / passphrase                                                        |
| Default base                      | Official OKX web3 API host (SDK default; override via `X402_FACILITATOR_URL`)                                  |
| Testnet support                   | Official seller docs: switch network constant to `eip155:1952` (one-line); mock merchant on testnet referenced |
| Verify                            | `verify(payload, requirements)` — signature/authorization check                                                |
| Settle                            | `settle(payload, requirements)` — on-chain settlement; optional `syncSettle`                                   |
| Settlement status                 | `getSettleStatus(txHash)` for pending reconciliation                                                           |
| Self-hosted facilitator required? | **No** for Phase 7 automated path when OKX credentials are provisioned                                         |

### Facilitator decision

**Hosted OKX facilitator is the production adapter.** Automated tests never call the internet; they inject a mock facilitator transport.

Live activation still requires:

1. `X402_ENABLED=true`
2. Complete testnet config (network 1952 only)
3. Configured recipient
4. OKX facilitator credentials (or explicit mock-only test harness)

Missing credentials with `X402_ENABLED=true` in production → **fail closed at startup**.

## 7. Recipient

| Rule                                                           | Status   |
| -------------------------------------------------------------- | -------- |
| Server-configured only (`X402_PAY_TO` / `X402_PAY_TO_ADDRESS`) | Required |
| Never hard-coded in source                                     | Enforced |
| Never client-overridable                                       | Enforced |
| Zero address rejected                                          | Enforced |
| Checksum / hex address validation                              | Enforced |

## 8. PRD paywall surface (not chosen ad-hoc)

| Surface                       | Role                                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **`POST /asp/v1/audit`**      | **Paid** A2MCP / x402 resource (PRD §23.5, Phase 7 tasks)                                                                   |
| `POST /api/v1/audits`         | Phase 6 public web create path — remains available for free/dev preview when payment mode is off or as free-preview surface |
| `GET /api/v1/audits/:handle`  | Status (not the paywall)                                                                                                    |
| `GET /api/v1/reports/:handle` | Report read (not the paywall)                                                                                               |

Payment protects **paid audit creation via `/asp/v1/audit`**, not scoring, AI enrichment content, or report mutation.

## 9. Compatibility decision

### **SUPPORTED**

Rationale:

1. Installed OKX packages are **x402 V2** with CAIP-2 networks.
2. X Layer **testnet chain 1952** is live and reachable over HTTPS RPC.
3. Official SDK maps a **distinct testnet stablecoin** with verified on-chain bytecode and 6 decimals.
4. Permit2 + x402 proxy contracts exist on testnet for the official exact scheme.
5. Hosted facilitator client exists; testnet network switch is documented.
6. No custom contract deployment is required.

Not **SUPPORTED_WITH_SELF_HOSTED_FACILITATOR** because the official hosted client is the intended path.

Not **BLOCKED** because testnet asset + network + scheme + facilitator client are present without guessing addresses.

## 10. Residual risks (non-blocking)

| Risk                                                        | Mitigation                                                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Facilitator credentials not provisioned in this environment | Default `X402_ENABLED=false`; mocks for automated tests; fail closed if enabled without config |
| Hosted facilitator kind list may lag for testnet            | Startup/runtime fail closed; fixture path covers unsupported combination                       |
| Live smoke needs faucet funds + wallet                      | Optional `pnpm x402:smoke` only; never required for automated acceptance                       |
| Unicode symbol `USD₮0`                                      | EIP-712 domain from official package (`name`/`version`); display uses safe symbol metadata     |

## 11. Security closure (post-assessment)

Automated payment security closure (no live smoke):

| Item                        | Status                                                                |
| --------------------------- | --------------------------------------------------------------------- |
| Official OKX facilitator    | Wired in `packages/payments` only (`OKXFacilitatorClient`)            |
| `getSettleStatus` reconcile | Worker + bounded lease/retry → `settled` / `failed` / `manual_review` |
| Settled-without-audit       | Recovery sweep + `x402-audit:<requirementId>` idempotency             |
| Idempotency-Key required    | 400 without key; unique hash; always-on body fingerprint              |
| Multi-worker fencing        | `owner_token` claim + shared-DB dual-service race test                |
| Wallet buyer                | Official ExactEvmScheme + EIP-1193 (connect on click)                 |
| Privacy sentinels           | Payment leakage unit + fixture tests                                  |
| Live facilitator acceptance | **NOT CLAIMED** — manual testnet review pending                       |

## 12. Rules for implementation

- Testnet-only when paid mode is on (refuse chain ID 196 / mainnet CAIP-2).
- Never accept client tx hash as payment proof.
- Never unlock resource before **settled**.
- Never call facilitator from automated unit/fixture tests without injected mock transport.
- `@okxweb3/*` only in approved payments adapter/buyer modules.
- No Phase 8 scope until manual testnet/payment review is accepted.
