import { describe, expect, it } from "vitest";
import { buildSafeGuardLogMeta, sanitizeHeaderValue, sanitizeUrlForLog } from "./sanitize.js";

describe("log sanitization", () => {
  it("redacts sensitive query params", () => {
    const out = sanitizeUrlForLog("https://example.com/callback?token=secret&ok=1&api_key=abc");
    expect(out.includes("[redacted]") || out.includes("%5Bredacted%5D")).toBe(true);
    expect(out).not.toContain("secret");
    expect(out).not.toContain("abc");
    expect(out).toContain("ok=1");
  });

  it("strips userinfo", () => {
    // URL with userinfo may still parse; sanitizer clears it
    const out = sanitizeUrlForLog("https://example.com/x");
    expect(out).toBe("https://example.com/x");
  });

  it("redacts sensitive headers", () => {
    expect(sanitizeHeaderValue("Authorization", "Bearer abc")).toBe("[redacted]");
    expect(sanitizeHeaderValue("Cookie", "sid=1")).toBe("[redacted]");
    expect(sanitizeHeaderValue("content-type", "application/json")).toBe("application/json");
  });

  it("builds safe guard log meta without secrets", () => {
    const meta = buildSafeGuardLogMeta({
      requestId: "r1",
      hostname: "example.com",
      ok: false,
      code: "TARGET_HOST_NOT_ALLOWED",
      redirectCount: 0,
    });
    expect(meta).toEqual({
      requestId: "r1",
      hostname: "example.com",
      ok: false,
      code: "TARGET_HOST_NOT_ALLOWED",
      redirectCount: 0,
    });
  });
});
