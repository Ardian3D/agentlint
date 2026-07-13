import { describe, expect, it } from "vitest";
import { assertPublicAuditUrlPolicy } from "./public-url-policy.js";

describe("assertPublicAuditUrlPolicy", () => {
  it("accepts https://example.com/path", () => {
    const r = assertPublicAuditUrlPolicy("https://example.com/path");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.sanitizedUrl).toBe("https://example.com/path");
      expect(r.hostname).toBe("example.com");
    }
  });

  it("rejects api_key query without echoing secret", () => {
    const secret = "secret-value-must-never-appear";
    const r = assertPublicAuditUrlPolicy(`https://example.com/path?api_key=${secret}`);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("PUBLIC_URL_QUERY_NOT_ALLOWED");
      expect(r.message).not.toContain(secret);
      expect(JSON.stringify(r)).not.toContain(secret);
    }
  });

  it("rejects non-secret query for MVP consistency", () => {
    const r = assertPublicAuditUrlPolicy("https://example.com/path?foo=bar");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("PUBLIC_URL_QUERY_NOT_ALLOWED");
      expect(r.message).not.toContain("foo=bar");
    }
  });

  it("rejects fragments", () => {
    const r = assertPublicAuditUrlPolicy("https://example.com/path#frag");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("PUBLIC_URL_QUERY_NOT_ALLOWED");
  });

  it("rejects credentials", () => {
    const r = assertPublicAuditUrlPolicy("https://user:pass@example.com/path");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("PUBLIC_URL_CREDENTIALS_NOT_ALLOWED");
  });
});
