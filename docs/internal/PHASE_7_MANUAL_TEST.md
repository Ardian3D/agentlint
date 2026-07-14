# Phase 7 Manual Product-Owner Checklist (x402 Testnet Payments)

**Automated status:** Payment security closure complete → historical **READY_FOR_MANUAL_TESTNET_REVIEW**  
**Manual testnet/payment review:** **Completed / Accepted**  
**Phase 7 status:** **ACCEPTED**  
**Product-owner sign-off date:** **2026-07-15**  
**Final source commit reviewed:** `81efbb542bc02147a706249871b5d998bc44687f`  
(`fix: reset stale x402 payment sessions safely`)

Use X Layer **testnet only**. Do **not** use mainnet or real-value funds.  
Do **not** claim mainnet or production paid enablement from this Phase 7 acceptance alone.

## Acceptance gate (REQUIRED) — COMPLETED

For **Phase 7 acceptance**, the following was **REQUIRED** and is now **satisfied**:

1. **One live testnet paid audit end-to-end** against the real hosted OKX facilitator on X Layer testnet — **PASS**.
2. Evidence came from the browser paid flow on `/audit?mode=paid` (Connect → Switch if needed → Pay → official ExactEvmScheme authorization → settle → exactly one audit).
3. Result showed a **real facilitator** verify/settle path — offline fixtures alone were not used as the sole acceptance basis.
4. Still forbidden going forward: mainnet, real-value funds, funded production wallets committed to repo, automated CI live smoke claims without actual runs.

### Product-owner reviewed behavior (final)

| Item                                                               | Result     |
| ------------------------------------------------------------------ | ---------- |
| Free preview remains available without wallet                      | **PASS**   |
| Paid mode is visually clear                                        | **PASS**   |
| Wallet connects only after explicit click                          | **PASS**   |
| X Layer testnet network handling                                   | **PASS**   |
| Payment amount, asset, recipient, and target summary               | **PASS**   |
| Official wallet authorization flow                                 | **PASS**   |
| One real X Layer testnet payment settled successfully              | **PASS**   |
| Settlement transaction proof / explorer link                       | **PASS**   |
| Exactly one audit created from the settled payment                 | **PASS**   |
| Audit completed successfully                                       | **PASS**   |
| Existing opaque public handle reused                               | **PASS**   |
| Automatic paid-to-audit/report handoff                             | **PASS**   |
| No manual refresh required in final flow                           | **PASS**   |
| `/audits/:publicHandle` resolves correctly                         | **PASS**   |
| Completed audit/report route resolves correctly                    | **PASS**   |
| Hydration mismatch removed                                         | **PASS**   |
| Historical settlement state restores from server                   | **PASS**   |
| No second signature or payment during restoration                  | **PASS**   |
| Pay CTA disappears after payment submission/settlement             | **PASS**   |
| Same URL can be audited again using a new payment session          | **PASS**   |
| Changed form details invalidate the old unsigned payment session   | **PASS**   |
| New payment session receives a new Idempotency-Key                 | **PASS**   |
| Challenge and signed retry use the same immutable request snapshot | **PASS**   |
| Duplicate click does not create duplicate payment/audit            | **PASS**   |
| Raw signature/payment payload not shown or persisted               | **PASS**   |
| Mobile and keyboard UX                                             | **PASS**   |
| **Overall product-owner decision**                                 | **ACCEPT** |

### Live E2E evidence summary (safe — no full secrets)

- **One real X Layer testnet payment settled** via the production OKX facilitator path.
- **Valid settlement tx hash** and **OKLink x-layer-testnet explorer proof** were available (**View transaction**).
- **Exactly one audit** was created from that settled payment.
- That audit **completed** successfully.
- Existing **opaque public handle** / report path was restored safely after settlement.
- **No second payment** was made during closure / restoration verification.
- Full tx hashes and handles are retained by the product owner offline; they are **not** re-pasted into this committed checklist.

### Final paid-session lifecycle (as accepted)

1. **One `Idempotency-Key`** per payment operation.
2. **One canonical immutable request body** bound for challenge + signed submit.
3. **Form changes** after challenge but before signature **invalidate** the unsigned client session → **Start a new payment session**.
4. **Signed / verifying / settlement_pending / settled** sessions **restore server state** only (no new key/challenge/pay).
5. **Settled operations never show Pay again**.

## Historical checklist (reference)

The original step-by-step UX / restore / transaction-proof checks remain useful for regression smoke. They were exercised during product-owner review and are recorded as **PASS** in the table above.

## Prerequisites (automated — historical)

Automated suites that supported readiness (fixtures, payments, ASP, dual-service race, etc.) were green prior to sign-off. **This documentation-only acceptance patch does not re-run those suites or claim a new live payment.**

## Product-owner decision

- [x] **Accepted** — live testnet paid audit E2E and full product-owner checklist **PASS** (2026-07-15)
- [ ] Pending product-owner payment / testnet review
- [ ] Changes requested

**Reviewer:** Product owner  
**Date:** **2026-07-15**  
**Final source commit reviewed:** `81efbb542bc02147a706249871b5d998bc44687f`  
**Overall decision:** **ACCEPT**

**Phase 7 is ACCEPTED.**  
**Recommended next phase:** Phase 8 — Operations, Analytics, and Abuse Controls (not started in this documentation patch).
