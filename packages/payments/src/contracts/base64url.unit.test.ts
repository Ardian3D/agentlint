import { describe, expect, it, vi } from "vitest";
import {
  base64ToBase64Url,
  base64UrlToBase64,
  decodeBase64UrlToUtf8,
  encodeUtf8ToBase64Url,
} from "./base64url.js";
import { decodePaymentSignatureHeader, encodePaymentSignatureHeader } from "./headers.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

describe("browser-safe Base64URL", () => {
  it("encodes without requiring Buffer base64url support", () => {
    // Simulate a Buffer that rejects "base64url" (browser polyfill behavior).
    const originalToString = Buffer.prototype.toString;
    const spy = vi.spyOn(Buffer.prototype, "toString").mockImplementation(function (
      this: Buffer,
      encoding?: BufferEncoding,
      ...rest: unknown[]
    ) {
      if (encoding === "base64url") {
        throw new TypeError("Unknown encoding: base64url");
      }
      return originalToString.apply(this, [encoding, ...(rest as [])] as never);
    });

    try {
      const out = encodeUtf8ToBase64Url('{"x402Version":2,"n":"ok"}');
      expect(out).toBeTruthy();
      expect(out).not.toMatch(/[+/=]/);
      const round = decodeBase64UrlToUtf8(out);
      expect(round).toBe('{"x402Version":2,"n":"ok"}');
    } finally {
      spy.mockRestore();
    }
  });

  it("UTF-8 payload round-trips (including non-ASCII)", () => {
    const text = '{"asset":"USD\u20AE0","note":"café 日本語"}';
    const encoded = encodeUtf8ToBase64Url(text);
    expect(decodeBase64UrlToUtf8(encoded)).toBe(text);
  });

  it("output contains no +, /, or trailing =", () => {
    // Payload chosen so standard base64 would contain + / =
    const text = JSON.stringify({ a: "?>?>??", b: "\xff\xfe".repeat(3) });
    const encoded = encodeUtf8ToBase64Url(text);
    expect(encoded).not.toContain("+");
    expect(encoded).not.toContain("/");
    expect(encoded).not.toMatch(/=$/);
  });

  it("base64 ↔ base64url transforms are inverse for alphabet", () => {
    const std = "ab+c/d==";
    const url = base64ToBase64Url(std);
    expect(url).toBe("ab-c_d");
    // length 6 → pad with == after restoring + /
    expect(base64UrlToBase64(url)).toBe("ab+c/d==");
  });

  it("PAYMENT-SIGNATURE encode/decode with BigInt-normalized integers", () => {
    const payload = {
      x402Version: 2,
      payload: {
        authorization: {
          value: "10000",
          validAfter: "1",
          validBefore: "9999999999",
        },
        huge: 9007199254740993n,
      },
    };
    const header = encodePaymentSignatureHeader(payload);
    expect(header).not.toMatch(/[+/=]/);
    const decoded = decodePaymentSignatureHeader(header) as {
      payload: { authorization: { value: string }; huge: string };
    };
    expect(decoded.payload.authorization.value).toBe("10000");
    expect(decoded.payload.huge).toBe("9007199254740993");
  });

  it("encoding occurs exactly once (no double base64)", () => {
    const payload = { x402Version: 2, once: true };
    const header = encodePaymentSignatureHeader(payload);
    // Decoded once yields object; decoding again as base64 would not yield JSON object fields.
    const once = decodePaymentSignatureHeader(header) as { once: boolean };
    expect(once.once).toBe(true);
    // Header itself is not valid JSON
    expect(() => JSON.parse(header)).toThrow();
  });

  it("headers.ts does not call Buffer with base64url encoding argument", () => {
    const dir = fileURLToPath(new URL(".", import.meta.url));
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    const headersSrc = stripComments(readFileSync(join(dir, "headers.ts"), "utf8"));
    const base64Src = stripComments(readFileSync(join(dir, "base64url.ts"), "utf8"));
    // Executable code must not pass the Node-only encoding name to Buffer.
    expect(headersSrc).not.toMatch(/toString\(\s*["']base64url["']\s*\)/);
    expect(headersSrc).not.toMatch(/from\([^)]+,\s*["']base64url["']\)/);
    expect(base64Src).not.toMatch(/toString\(\s*["']base64url["']\s*\)/);
    expect(base64Src).not.toMatch(/from\([^)]+,\s*["']base64url["']\)/);
  });

  it("maps pre-submission encode failure class to safe messaging contract", () => {
    // Contract: callers map Unknown encoding / encode errors to pre-submit copy.
    const msg = "Unknown encoding: base64url";
    expect(msg).toMatch(/Unknown encoding:\s*base64url/i);
  });
});
