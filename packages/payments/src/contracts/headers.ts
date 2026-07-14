import { stringifyJsonSafe } from "./json-safe.js";
import { decodeBase64UrlToUtf8, encodeUtf8ToBase64Url, utf8ByteLength } from "./base64url.js";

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
  const bytes = utf8ByteLength(headerValue);
  if (bytes > maxBytes) {
    throw new Error("PAYMENT_HEADER_TOO_LARGE");
  }
}

/**
 * Encode payment-required object for the PAYMENT-REQUIRED header.
 * Uses base64url JSON (SDK-compatible transport).
 * BigInt values (if any) become canonical decimal strings at this boundary only.
 *
 * Encoding is browser-safe: never the Node-only base64url Buffer encoding name
 * (unsupported in many browser polyfills → "Unknown encoding: base64url").
 */
export function encodePaymentRequiredHeader(body: unknown): string {
  const json = stringifyJsonSafe(body);
  return encodeUtf8ToBase64Url(json);
}

export function decodePaymentSignatureHeader(header: string): unknown {
  assertPaymentHeaderSize(header, MAX_PAYMENT_SIGNATURE_HEADER_BYTES);
  // Accept base64url or raw JSON for test fixtures.
  const trimmed = header.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as unknown;
  }
  // Official transport: Base64URL JSON. Decoder also accepts standard Base64 (+/).
  const json = decodeBase64UrlToUtf8(trimmed);
  return JSON.parse(json) as unknown;
}

/**
 * Encode PAYMENT-SIGNATURE payload.
 * Serialization boundary: BigInt → decimal string (exact), never Number().
 * Base64URL boundary: UTF-8 → standard Base64 → Base64URL (via encodeUtf8ToBase64Url).
 * Matches SDK intent (JSON + base64); AgentLint uses URL-safe Base64URL headers.
 */
export function encodePaymentSignatureHeader(payload: unknown): string {
  const json = stringifyJsonSafe(payload);
  return encodeUtf8ToBase64Url(json);
}

export function encodePaymentResponseHeader(body: unknown): string {
  return encodePaymentRequiredHeader(body);
}
