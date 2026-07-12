import { describe, expect, it } from "vitest";
import { hashRateLimitSubject, resolveClientIp } from "./rate-limit.js";

describe("rate limit helpers", () => {
  it("hashes subjects so raw IPs are not used as redis keys", () => {
    const a = hashRateLimitSubject("secret-value-for-tests-32chars!!", "1.2.3.4");
    const b = hashRateLimitSubject("secret-value-for-tests-32chars!!", "1.2.3.4");
    const c = hashRateLimitSubject("secret-value-for-tests-32chars!!", "5.6.7.8");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toContain("1.2.3.4");
    expect(a.length).toBe(32);
  });

  it("does not trust X-Forwarded-For without trustProxy", () => {
    const ip = resolveClientIp(
      {
        ip: "10.0.0.5",
        headers: { "x-forwarded-for": "9.9.9.9" },
      },
      { trustProxy: false },
    );
    expect(ip).toBe("10.0.0.5");
  });

  it("uses first X-Forwarded-For hop when trustProxy is enabled", () => {
    const ip = resolveClientIp(
      {
        ip: "10.0.0.5",
        headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.5" },
      },
      { trustProxy: true },
    );
    expect(ip).toBe("9.9.9.9");
  });
});
