/**
 * Browser- and Node-safe Base64URL helpers for x402 payment headers.
 *
 * Node Buffer supports encoding "base64url", but many browser Buffer polyfills
 * only implement "base64" and throw: Unknown encoding: base64url.
 *
 * Prefer this over Buffer.from(...).toString("base64url") on any path that may
 * run in the browser (PAYMENT-SIGNATURE / PAYMENT-REQUIRED encoding).
 *
 * Algorithm:
 * 1. UTF-8 encode the string
 * 2. Standard Base64
 * 3. Base64URL transform: + → -, / → _, strip trailing =
 */

function utf8Bytes(text: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text);
  }
  // Node without TextEncoder (very old) — standard utf8 only.
  return new Uint8Array(Buffer.from(text, "utf8"));
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(bytes);
  }
  return Buffer.from(bytes).toString("utf8");
}

/** Standard Base64 (with padding) from bytes — never uses "base64url" encoding name. */
function bytesToStandardBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    // Use only "base64" (universally supported). Do not use "base64url".
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function standardBase64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/** RFC 4648 §5 Base64URL alphabet, no padding. */
export function base64ToBase64Url(standardBase64: string): string {
  return standardBase64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** Restore standard Base64 (with padding) from Base64URL. */
export function base64UrlToBase64(base64url: string): string {
  let b64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4;
  if (pad === 2) b64 += "==";
  else if (pad === 3) b64 += "=";
  else if (pad === 1) {
    // Invalid length; leave as-is and let decoder fail.
  }
  return b64;
}

/**
 * Encode a UTF-8 string as unpadded Base64URL.
 * Safe in browsers that lack Buffer "base64url" support.
 */
export function encodeUtf8ToBase64Url(text: string): string {
  const bytes = utf8Bytes(text);
  return base64ToBase64Url(bytesToStandardBase64(bytes));
}

/**
 * Decode an unpadded (or padded) Base64URL string to UTF-8.
 * Also accepts standard Base64 input (with + /).
 */
export function decodeBase64UrlToUtf8(encoded: string): string {
  const trimmed = encoded.trim();
  // If it looks like standard base64 only, still decode via base64 path.
  const b64 = /[-_]/.test(trimmed) ? base64UrlToBase64(trimmed) : trimmed;
  return bytesToUtf8(standardBase64ToBytes(b64));
}

/** UTF-8 byte length without relying on Buffer.byteLength. */
export function utf8ByteLength(text: string): number {
  return utf8Bytes(text).byteLength;
}
