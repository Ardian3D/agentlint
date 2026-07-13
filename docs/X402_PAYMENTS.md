# x402 V2 Payments (Phase 7 — X Layer Testnet)

## Status

Phase 7 implements **testnet-only** x402 V2 payment gating for the PRD paid A2MCP endpoint.

- **Protocol:** x402 **V2** (`x402Version = 2`)
- **Network:** X Layer testnet `eip155:1952` (chain ID **1952**)
- **Default:** `X402_ENABLED=false`
- **No custom smart contracts** (ADR-003)
- **No mainnet** while Phase 7 paid mode is enabled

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

1. Client calls `POST /asp/v1/audit` without `PAYMENT-SIGNATURE`.
2. Server returns **HTTP 402** with:
   - `PAYMENT-REQUIRED` header (base64url JSON)
   - Safe JSON body (testnet labels, amount display, recipient summary, requirement id)
3. Client obtains a protocol payment authorization (wallet / agent).
4. Client retries with official **`PAYMENT-SIGNATURE`** header.
5. Server **verifies** via facilitator adapter, then **settles**.
6. Only status **`settled`** unlocks audit prepare + enqueue.
7. Response may include `PAYMENT-RESPONSE` (no raw secrets).

## Binding rules

Server-authoritative only:

- network / chain id
- asset contract
- integer amount (base units)
- recipient (`X402_PAY_TO`)
- resource (`/asp/v1/audit`)
- expiry / requirement id

Rejected:

- client price / asset / recipient / network overrides
- raw tx hash as sole proof
- floating-point amounts
- mainnet when Phase 7 paid mode is on

## State machine

`required → verification_pending → verified → settlement_pending → settled`

- **`verified` does not unlock**
- **`settled` unlocks** (or `replayed` for safe idempotent replay)
- Terminal: `failed`, `expired`, `settled`/`replayed`

## Config (see `.env.example`)

Required when `X402_ENABLED=true`:

- `X402_VERSION=2`
- `X402_NETWORK=eip155:1952`
- `X402_CHAIN_ID=1952`
- `X402_ASSET_ADDRESS` (official testnet USDT0)
- `X402_PRICE_BASE_UNITS` (integer string)
- `X402_PAY_TO` (or `X402_PAY_TO_ADDRESS`)
- Facilitator credentials in production (`OKX_API_KEY`, secret, passphrase)

## Package boundary

```text
apps/api → @agentlint/payments → database payment_intents / payment_events
apps/web → public DTO / EIP-1193 adapter only
audit-engine ✗ payments
ai-enrichment ✗ payments
```

## Offline fixtures

```bash
pnpm x402:fixture
pnpm test:payments
```

No internet, no API keys, no funded wallets.

## Optional smoke

```bash
X402_ENABLED=true X402_SMOKE_CONFIRM=YES pnpm x402:smoke
```

Not required for automated acceptance. Never claim smoke success unless actually run.

## Manual review

See `docs/internal/PHASE_7_MANUAL_TEST.md` — remains **pending** until product-owner sign-off.
