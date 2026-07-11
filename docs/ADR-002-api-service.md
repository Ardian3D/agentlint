# ADR-002: Separate Express API Service for Paid A2MCP Endpoint

- **Status:** Accepted
- **Date:** 2026-07-11
- **PRD reference:** Sections 16, 17.1, 18, 20.3, Phase 7
- **Deciders:** Product architecture (PRD v1.1)

## Context

AgentLint must expose:

1. A public product website (marketing, audit form, reports, badges)
2. A paid A2MCP-compatible endpoint (`POST /asp/v1/audit`) gated by **OKX x402** payment
3. Outbound HTTP scanning with strict SSRF controls, timeouts, and concurrency limits

Official OKX Payment seller integration documents Express-oriented packages:

```text
@okxweb3/x402-express
@okxweb3/x402-core
@okxweb3/x402-evm
```

Seller middleware pattern (verified from official docs, 2026-07-11):

- `paymentMiddleware` + `x402ResourceServer` from `@okxweb3/x402-express`
- `OKXFacilitatorClient` from `@okxweb3/x402-core`
- `ExactEvmScheme` from `@okxweb3/x402-evm/exact/server`
- Network CAIP-2: `eip155:196` (X Layer mainnet), `eip155:1952` (testnet)
- Price as USD string (e.g. `"$0.01"`)
- Facilitator auth: API key, secret key, passphrase

## Decision

Run the paid audit API as a **separate Node.js + Express service** (`apps/api`), deployed independently from the Next.js web app.

| Surface    | Runtime                      | Responsibility                                                              |
| ---------- | ---------------------------- | --------------------------------------------------------------------------- |
| `apps/web` | Next.js 16 App Router        | Landing, form BFF, public reports, ops UI                                   |
| `apps/api` | Express on long-running Node | `/asp/v1/audit`, x402 middleware, public audit API, health/ready, admin API |

Web may call the API over HTTPS for free previews and report retrieval. Web must not embed wallet secrets or OKX facilitator credentials in client bundles.

## Alternatives Considered

| Alternative                             | Why rejected for MVP                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Next.js Route Handlers for paid ASP     | Official seller SDK is Express-first; long-running outbound scans fit poorly with serverless duration limits |
| Next.js + Coinbase `@x402/express` only | PRD requires OKX Payment SDK / OKX facilitator for OKX.AI marketplace settlement                             |
| Combined single Express SSR app         | Loses Next.js 16 product surface and App Router benefits required by PRD                                     |
| Custom raw HTTP 402 without SDK         | Higher integration risk; loses facilitator verification                                                      |

## Consequences

**Positive**

- Payment middleware isolated from rendering
- Independent scaling and egress controls for scanners
- Matches official OKX seller sample architecture
- API cold-start / uptime can be controlled with always-on Node hosting (Railway, Render, Fly)

**Negative / costs**

- Two deployables and CORS configuration
- Shared contract discipline required (Zod schemas in `packages/shared`)
- Local development needs two processes (`pnpm dev:web`, `pnpm dev:api`)

## Risks

| Risk                                 | Mitigation                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| x402 middleware API drift            | Isolate adapter in `apps/api/src/middleware/x402.ts`; pin SDK versions; integration tests with mocked facilitator |
| Payment verified but audit times out | Idempotency keys; do not re-scan on client retry; return stored result                                            |
| Web/API version skew                 | Monorepo shared packages; release both from same commit when contracts change                                     |
| Serverless cold start on free tiers  | Prefer always-on API host for paid endpoint; health checks                                                        |

## Implementation Notes (Verified vs Uncertain)

**Verified (official OKX seller docs):**

- Express packages and middleware names above
- Network IDs 196 / 1952
- Price format `"$0.01"` with automatic stablecoin conversion
- Credentials: `OKX_API_KEY`, secret, passphrase + pay-to address

**To re-verify in Phase 7 before coding:**

- Exact 402 response header shape (`PAYMENT-REQUIRED` vs legacy fields)
- How payment signature is attached on replay (`PAYMENT-SIG` appears in Java docs)
- Idempotency interaction with SDK middleware retries
- Whether POST body routes need different route-key syntax than `"GET /path"` samples

Do not invent SDK APIs. Follow installed package types and official docs at integration time.

## Environment Alignment

PRD env names map conceptually to SDK usage:

| PRD variable                                            | SDK / runtime use                       |
| ------------------------------------------------------- | --------------------------------------- |
| `X402_ENABLED`                                          | Feature gate; false in local unpaid dev |
| `ASP_PRICE_USD`                                         | Convert to `"$0.01"` style price string |
| `X402_PAY_TO_ADDRESS`                                   | `payTo`                                 |
| `X402_NETWORK`                                          | default `eip155:196`                    |
| `OKX_API_KEY` / `OKX_API_SECRET` / `OKX_API_PASSPHRASE` | Facilitator client auth                 |
