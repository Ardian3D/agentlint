import { createHash } from "node:crypto";

/** Stable SHA-256 hex of a canonical JSON-ish payload (no secrets stored). */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function fingerprintPaymentAuthorization(payload: unknown): string {
  // Deterministic stringify for fingerprint only — never store raw payload.
  const canonical = stableStringify(payload);
  return sha256Hex(`x402-auth-v2:${canonical}`);
}

export function fingerprintRequirement(parts: {
  protocolVersion: number;
  scheme: string;
  network: string;
  asset: string;
  amountBaseUnits: string;
  payTo: string;
  resource: string;
  expiresAt: string;
  priceVersion: string;
}): string {
  return sha256Hex(
    [
      "x402-req-v2",
      parts.protocolVersion,
      parts.scheme,
      parts.network,
      parts.asset.toLowerCase(),
      parts.amountBaseUnits,
      parts.payTo.toLowerCase(),
      parts.resource,
      parts.expiresAt,
      parts.priceVersion,
    ].join("|"),
  );
}

export function fingerprintRequestBody(body: unknown): string {
  return sha256Hex(`x402-body-v1:${stableStringify(body)}`);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}
