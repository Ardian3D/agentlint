# Phase 7 Manual Product-Owner Checklist (x402 Testnet Payments)

**Status: Pending product-owner payment review**

Use X Layer **testnet only**. Do not use mainnet or real-value funds.

## Setup

1. `docker compose up -d`
2. `pnpm install`
3. `pnpm db:migrate`
4. Configure `.env` with `X402_ENABLED=true`, testnet network `eip155:1952`, recipient, price base units, and facilitator credentials (or mock harness for local demo).
5. Start API + web
6. Confirm testnet badge / labels are visible

## Checklist

| #   | Step                                                                   | Pass? | Notes |
| --- | ---------------------------------------------------------------------- | ----- | ----- |
| 1   | Testnet label visible                                                  |       |       |
| 2   | Price / network / asset clear before signing                           |       |       |
| 3   | Wallet not connected automatically on page load                        |       |       |
| 4   | Wrong network state shows safe switch action                           |       |       |
| 5   | Payment signature request understandable                               |       |       |
| 6   | No seed phrase / private key request                                   |       |       |
| 7   | Payment success starts exactly one audit                               |       |       |
| 8   | Refresh restores paid state from server                                |       |       |
| 9   | Duplicate click does not pay twice                                     |       |       |
| 10  | Expired requirement handled safely                                     |       |       |
| 11  | Facilitator unavailable state is honest                                |       |       |
| 12  | Settlement pending does not demand immediate repayment                 |       |       |
| 13  | Report still uses opaque handle                                        |       |       |
| 14  | No raw payment payload in UI                                           |       |       |
| 15  | Mobile and keyboard navigation                                         |       |       |
| 16  | Explorer link (if shown) uses verified testnet explorer + safe tx hash |       |       |
| 17  | Manual review status remains pending until signed                      |       |       |

## Product-owner decision

- [ ] **Pending** product-owner payment review
- [ ] Accepted
- [ ] Changes requested

Reviewer: _______________  
Date: _______________

**Do not start Phase 8 until this review is accepted.**
