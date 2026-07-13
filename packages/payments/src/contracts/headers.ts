import { stringifyJsonSafe } from "./json-safe.js";

/** Official x402 V2 HTTP header names (from @okxweb3/x402-core). */
export const PAYMENT_REQUIRED_HEADER = "PAYMENT-REQUIRED";
export const PAYMENT_SIGNATURE_HEADER = "PAYMENT-SIGNATURE";
export const PAYMENT_RESPONSE_HEADER = "PAYMENT-RESPONSE";

/** Hard limits — never stream unbounded payment headers. */
export const MAX_PAYMENT_SIGNATURE_HEADER_BYTES = 16_384;
export const MAX_PAYMENT_REQUIRED_HEADER_BYTES = 16_384;

export function getPaymentSignatureHeader(
  headers: Record<string, string | string[] | undefined>,
): string | undefined {
  const raw =
    headers["payment-signature"] ?? headers["PAYMENT-SIGNATURE"] ?? headers["Payment-Signature"];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === "string" ? raw : undefined;
}

export function assertPaymentHeaderSize(headerValue: string, maxBytes: number): void {
  const bytes = Buffer.byteLength(headerValue, "utf8");
  if (bytes > maxBytes) {
    throw new Error("PAYMENT_HEADER_TOO_LARGE");
  }
}

/**
 * Encode payment-required object for the PAYMENT-REQUIRED header.
 * Uses base64url JSON (SDK-compatible transport).
 * BigInt values (if any) become canonical decimal strings at this boundary only.
 */
export function encodePaymentRequiredHeader(body: unknown): string {
  const json = stringifyJsonSafe(body);
  return Buffer.from(json, "utf8").toString("base64url");
}

export function decodePaymentSignatureHeader(header: string): unknown {
  assertPaymentHeaderSize(header, MAX_PAYMENT_SIGNATURE_HEADER_BYTES);
  // Accept base64url or raw JSON for test fixtures.
  const trimmed = header.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as unknown;
  }
  // Official @okxweb3 uses standard base64; we also accept base64url.
  try {
    const json = Buffer.from(trimmed, "base64url").toString("utf8");
    return JSON.parse(json) as unknown;
  } catch {
    const json = Buffer.from(trimmed, "base64").toString("utf8");
    return JSON.parse(json) as unknown;
  }
}

/**
 * Encode PAYMENT-SIGNATURE payload.
 * Serialization boundary: BigInt → decimal string (exact), never Number().
 * Matches SDK intent (JSON + base64); AgentLint uses base64url for URL-safe headers.
 */
export function encodePaymentSignatureHeader(payload: unknown): string {
  const json = stringifyJsonSafe(payload);
  return Buffer.from(json, "utf8").toString("base64url");
}

export function encodePaymentResponseHeader(body: unknown): string {
  return encodePaymentRequiredHeader(body);
}
