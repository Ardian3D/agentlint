import { randomBytes } from "node:crypto";

/** Public report slug: 128 bits of entropy, base64url (22 chars). */
export const PUBLIC_SLUG_BYTES = 16;

/** Audit public handle (status + share): 128 bits of entropy, base64url (22 chars). */
export const PUBLIC_HANDLE_BYTES = 16;

/** Badge management token: 192 bits of entropy, base64url (32 chars). */
export const BADGE_TOKEN_BYTES = 24;

/** Ownership challenge token: 192 bits of entropy. */
export const OWNERSHIP_TOKEN_BYTES = 24;

function base64Url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

export function generatePublicSlug(): string {
  return base64Url(randomBytes(PUBLIC_SLUG_BYTES));
}

/** Opaque unguessable public handle for audit status and unlisted report access. */
export function generatePublicHandle(): string {
  return base64Url(randomBytes(PUBLIC_HANDLE_BYTES));
}

export function generateBadgeToken(): string {
  return base64Url(randomBytes(BADGE_TOKEN_BYTES));
}

export function generateOwnershipToken(): string {
  return base64Url(randomBytes(OWNERSHIP_TOKEN_BYTES));
}

/** Approximate entropy bits for a base64url token of given byte length. */
export function entropyBitsFromByteLength(byteLength: number): number {
  return byteLength * 8;
}

export function assertMinEntropyBits(byteLength: number, minBits: number): void {
  if (entropyBitsFromByteLength(byteLength) < minBits) {
    throw new Error(`Token entropy ${byteLength * 8} bits is below required ${minBits} bits`);
  }
}
