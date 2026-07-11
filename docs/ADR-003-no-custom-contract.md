# ADR-003: No Custom Smart Contract in MVP

- **Status:** Accepted
- **Date:** 2026-07-11
- **PRD reference:** Sections 4.3, 5.2, 17.2, 18.1, 18.5, Non-goals
- **Deciders:** Product architecture (PRD v1.1)

## Context

AgentLint uses blockchain for **payment and settlement only**, via:

- OKX x402 payment protocol
- OKX Payment / Facilitator SDK
- X Layer (`eip155:196` mainnet, `eip155:1952` testnet)

Some product teams add custom contracts (attestations, tokens, staking) to appear more “on-chain.” That work expands scope without improving core audit value for the MVP.

## Decision

**Do not design, write, deploy, or verify any custom smart contract for the MVP.**

Blockchain usage is limited to:

1. Returning HTTP 402 payment requirements for the paid ASP endpoint
2. Verifying payment payloads server-side through the OKX facilitator
3. Settlement on X Layer using OKX infrastructure
4. Storing **off-chain** payment metadata (hashed references, status, optional settlement tx hash) in PostgreSQL

Optional on-chain report attestation (`IAuditAttestationRegistry` in PRD §18.5) is **explicitly deferred** until after production MVP listing.

## Alternatives Considered

| Alternative                                          | Why rejected for MVP                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Custom payment escrow contract                       | Reimplements what x402 + facilitator already provide; key management and audit burden |
| On-chain score attestation registry                  | Nice-to-have for trust; not required for paid audits or marketplace listing           |
| Token / NFT / staking                                | Explicit non-goal; dilutes product focus                                              |
| Self-hosted payment verifier without OKX facilitator | Higher risk of settlement mismatch with OKX.AI agents                                 |

## Consequences

**Positive**

- Faster path to a safe paid ASP
- Smaller security review surface (no contract bugs, no deployer keys for contracts)
- Clear product story: payments via industry protocol, product value is audit quality
- Aligns with principle “minimal blockchain complexity”

**Negative / costs**

- No immutable on-chain proof of scores in MVP (public report URL + badge instead)
- Dependence on OKX facilitator availability and credential provisioning

## Risks

| Risk                                                     | Mitigation                                                                       |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Stakeholders request a contract “for demos”              | Point to this ADR and PRD non-goals; use public report + badge for shareability  |
| Facilitator outage blocks paid path                      | Ops kill switch / clear error; free preview may remain available; health metrics |
| Misunderstanding that AgentLint is “not on-chain enough” | Public docs explain x402 on X Layer as the payment rail                          |

## Status Rule

Any PR that introduces Solidity sources, Hardhat/Foundry projects, or custom contract deployment scripts **before Phase 11 / post-MVP** is a scope violation unless a new ADR supersedes this decision.
