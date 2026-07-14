# Phase 7 Manual Product-Owner Checklist (x402 Testnet Payments)

**Automated status:** Payment security closure complete → **READY_FOR_MANUAL_TESTNET_REVIEW**  
**Phase 7 ACCEPTED:** **No** — this checklist + live smoke still required.

Use X Layer **testnet only**. Do **not** use mainnet or real-value funds.  
Do **not** claim live facilitator acceptance until this review is signed.

## Acceptance gate (REQUIRED)

For **Phase 7 acceptance**, the following is **REQUIRED** (not optional):

1. **One live testnet paid audit end-to-end** against the real hosted OKX facilitator on X Layer testnet.
2. Evidence may come from either:
   - Browser paid flow on `/audit?mode=paid` → shared form → **Connect wallet** → **Switch to X Layer** if needed → **Pay** (internal challenge) → official ExactEvmScheme authorization → `PAYMENT-SIGNATURE` → settled → exactly one audit, and/or
   - `X402_SMOKE_CONFIRM=YES pnpm x402:smoke` (script path)
3. The result must show a **real facilitator** verify/settle path — offline fixtures and mock transports alone are **not** sufficient for Phase 7 ACCEPTED.
4. Still forbidden: mainnet, real-value funds, funded production wallets committed to repo, automated CI live smoke claims.

### UX smoke (no live payment required for this sub-check)

Before signing a real payment, confirm:

1. `/audit` has **one** Target URL field (mode selector Free / Paid).
2. `/audit?mode=paid` selects paid mode with **no hydration mismatch** (console free of React hydration errors on mode/aria/tabIndex).
3. Mode selector **active** segment is dark charcoal with white text (inactive stays light).
4. Mode switch preserves form values and updates URL (`?mode=paid` / `?mode=free`) without full reload.
5. Paid panel shows TESTNET / network / amount; recipient/expiry after challenge; errors appear **inside** the payment panel.
6. Primary CTA is state-aware: **Connect wallet** → **Switch to X Layer testnet** → **Pay 0.01 USD₮0**. No user-facing **Request paid challenge**.
7. Navbar on paid mode mirrors wallet state after hydration; free mode keeps **Audit an API**.
8. No wallet modal / signature on page load.
9. Click **Pay** (when ready) does **not** show `Do not know how to serialize a BigInt` or `Unknown encoding: base64url`.
10. Stop before approving a real payment unless intentionally completing the live E2E.

### Settled-state restoration (existing settled payment only — do not pay again)

Using an **already settled** test payment / requirement id:

1. Start API + web (`X402_ENABLED=true` so payment workers start with the API).
2. Open `/audit?mode=paid`; ensure safe restore metadata has the opaque `requirementId` (sessionStorage key `agentlint.payment.restore.v1`) **or** trigger a historical 202 path in a prior session.
3. Confirm first paint has no hydration mismatch; restore/poll starts **after** hydration.
4. Confirm UI polls `GET /asp/v1/payments/:requirementId/status` and shows **settled** from the server.
5. Confirm it does **not** request a wallet signature, does **not** create a new challenge, does **not** call settle, does **not** open a wallet popup on load.
6. Confirm **automatic** redirect to existing `/audits/{publicHandle}` (processing) or `/reports/{publicHandle}` (completed) — no manual refresh.
7. Confirm DB intent has **both** `audit_id` and `public_handle`; `safe_error_code` is **null**.
8. Confirm payment status DTO includes **paymentProof** with TESTNET, amount, and **View transaction** when `settlement_tx_hash` is valid (`https://www.oklink.com/x-layer-testnet/tx/<hash>`). Opening the link does not pay again.
9. On the completed **paid** report, confirm compact **Payment proof** section and explorer link; free preview reports must not show it.
10. **Paid-to-audit handoff (existing settled op only — do not pay again):**
    - Query `GET /asp/v1/payments/:requirementId/status` → note `publicHandle`, `statusUrl`, `reportUrl`, `auditReady` (log prefixes only).
    - Confirm handle exists on `audits` row and `GET /api/v1/audits/:handle` is 200.
    - Open `statusUrl` in the browser — must **not** show global “Page not found”.
    - If completed + `reportUrl`, open report path and confirm report UI.
    - On payment page after settle: **Pay** button absent; **View transaction** present; no wallet popup/new challenge.
    - If stuck on “Starting audit” with no handle: bounded poll + **Retry status check** (GET only).
11. Optional local repair: `pnpm --filter @agentlint/payments repair:settled-attachments` (counts/prefixes only).

### Transaction proof (existing settled tx only — do not pay again)

1. Use the already-settled testnet payment (stored `settlement_tx_hash`).
2. Open status restore and/or `/reports/{handle}`.
3. Confirm explorer base is OKLink **x-layer-testnet** (not mainnet).
4. Confirm link uses new tab + `noopener noreferrer`.
5. Do **not** paste full tx hashes into committed screenshots/logs unless policy allows.

## Prerequisites (automated already green)

- `pnpm x402:fixture` (**43/43** offline cases)
- `pnpm test:payments` + ASP payment + dual-service race integration tests
- Migration `0005_payment_security_closure` applied
- Official production facilitator wiring present (credentials only at runtime; never committed)

## Setup (live testnet)

1. `docker compose up -d`
2. `pnpm install`
3. `pnpm db:migrate`
4. Configure `.env`:
   - `X402_ENABLED=true`
   - `X402_NETWORK=eip155:1952` / chain `1952` only
   - `X402_PAY_TO`, `X402_PRICE_BASE_UNITS`
   - Production path: real **test** OKX API key / secret / passphrase (never commit)
5. Start API + web
6. Confirm TESTNET labels and free path still work

## Checklist

| #   | Step                                                                                          | Pass? | Notes |
| --- | --------------------------------------------------------------------------------------------- | ----- | ----- |
| 1   | TESTNET label visible                                                                         |       |       |
| 2   | Price / network / asset / recipient clear before signing                                      |       |       |
| 3   | Wallet not connected automatically on page load                                               |       |       |
| 4   | Wrong network state shows safe switch to X Layer testnet                                      |       |       |
| 5   | Payment signature request understandable (official x402 auth)                                 |       |       |
| 6   | No seed phrase / private key request                                                          |       |       |
| 7   | Payment success starts exactly one audit                                                      |       |       |
| 8   | Refresh restores paid state from server                                                       |       |       |
| 9   | Duplicate click does not pay twice                                                            |       |       |
| 10  | Expired requirement handled safely                                                            |       |       |
| 11  | Facilitator unavailable state is honest                                                       |       |       |
| 12  | Settlement pending says **do not pay again** (no re-settle demand)                            |       |       |
| 13  | Report still uses opaque handle                                                               |       |       |
| 14  | No raw payment payload / signature in UI or console                                           |       |       |
| 15  | Mobile and keyboard navigation                                                                |       |       |
| 16  | Explorer link (if shown) uses verified testnet explorer + safe tx hash                        |       |       |
| 17  | Missing Idempotency-Key rejected safely                                                       |       |       |
| 18  | Free preview path (`POST /api/v1/audits`) still works                                         |       |       |
| 19  | **REQUIRED:** live testnet paid audit E2E (browser and/or `x402:smoke`) with real facilitator |       |       |
| 20  | Manual review status remains pending until this form is signed                                |       |       |

## Product-owner decision

- [ ] **Pending** product-owner payment / testnet review
- [ ] Accepted (only after **required** live testnet paid audit E2E passes)
- [ ] Changes requested

Reviewer: _______________  
Date: _______________

Live E2E evidence (tx / public handle / notes): _______________

**Do not start Phase 8 until this review is accepted.**
