import { describe, expect, it } from "vitest";
import {
  canonicalRequestUrlForFingerprint,
  toPersistedDisplayUrl,
  urlContainsSensitiveQuery,
} from "./url-privacy.js";

describe("url privacy", () => {
  it("strips query and fragment from persisted display URL", () => {
    const raw = "https://api.example.com/v1/health?api_key=secret-value&x=1#frag";
    const display = toPersistedDisplayUrl(raw);
    expect(display).toBe("https://api.example.com/v1/health");
    expect(display).not.toContain("secret-value");
    expect(display).not.toContain("api_key");
    expect(urlContainsSensitiveQuery(raw)).toBe(true);
  });

  it("fingerprint canonical keeps query but strips credentials and fragment", () => {
    const raw = "https://user:pass@api.example.com/path?token=abc#h";
    const canon = canonicalRequestUrlForFingerprint(raw);
    expect(canon).toContain("token=abc");
    expect(canon).not.toContain("user:pass");
    expect(canon).not.toContain("#h");
  });
});
