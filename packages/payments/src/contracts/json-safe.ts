/**
 * Narrow JSON transport helpers for payment payloads.
 * Used only at serialization boundaries (PAYMENT-SIGNATURE header, EIP-712 wallet
 * params that wallets expect as JSON strings). Does not patch BigInt.prototype.
 */

/**
 * Recursively convert BigInt values to canonical decimal strings for JSON transport.
 * Leaves strings, numbers, booleans, null, and plain objects/arrays otherwise unchanged.
 * Does not mutate the input.
 */
export function jsonSafeForTransport(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString(10);
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => jsonSafeForTransport(item));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = jsonSafeForTransport(v);
    }
    return out;
  }
  return value;
}

/**
 * JSON.stringify with BigInt → decimal string replacer (transport boundary only).
 * Prefer this over bare JSON.stringify for payment headers and wallet typed-data params.
 */
export function stringifyJsonSafe(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString(10) : v));
}
