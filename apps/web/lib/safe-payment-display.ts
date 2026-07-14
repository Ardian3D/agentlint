/**
 * Safe, non-authoritative payment display defaults for UI before a challenge exists.
 * Amount/asset/recipient for authorization always come from the server challenge.
 * These constants mirror public Phase 7 product copy only.
 */

export const SAFE_PAYMENT_DISPLAY = {
  testnet: true as const,
  networkLabel: "X Layer testnet",
  networkCaip2: "eip155:1952",
  assetSymbol: "USD₮0",
  /** Display amount — server challenge amountDisplay is authoritative once present. */
  amountDisplay: "0.01 USD₮0",
  /** Pay button label uses the same public product price until challenge overrides. */
  payButtonLabel: "Pay 0.01 USD₮0",
  protectedOperation: "Paid audit",
} as const;

export function payButtonLabelFromChallenge(amountDisplay?: string | null): string {
  if (amountDisplay && amountDisplay.trim()) {
    return `Pay ${amountDisplay.trim()}`;
  }
  return SAFE_PAYMENT_DISPLAY.payButtonLabel;
}
