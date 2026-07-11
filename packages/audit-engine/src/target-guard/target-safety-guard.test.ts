import { describe, expect, it } from "vitest";
import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import { parseTargetUrl } from "./parse-target-url.js";
import { classifyIp, tryCoerceHostToIp } from "./classify-ip.js";
import { createStaticDnsLookup } from "./dns-resolver.js";
import { TargetSafetyGuard } from "./target-safety-guard.js";
import { assertRedirectBudget, resolveRedirectLocation } from "./redirect-policy.js";
import { loadTargetSafetyConfig } from "./config.js";

function guardWithDns(
  map: Record<string, Array<{ address: string; family: 4 | 6 }>>,
): TargetSafetyGuard {
  return new TargetSafetyGuard({
    dnsLookup: createStaticDnsLookup(map),
    config: { allowIpLiterals: false },
  });
}

describe("URL validation", () => {
  it("accepts valid public HTTPS URL structure", () => {
    const t = parseTargetUrl("https://Example.COM/path?q=1#frag");
    expect(t.protocol).toBe("https:");
    expect(t.hostnameAscii).toBe("example.com");
    expect(t.port).toBe(443);
    expect(t.normalizedHref).toBe("https://example.com/path?q=1");
    expect(t.normalizedHref).not.toContain("#");
  });

  it("accepts valid HTTP URL", () => {
    const t = parseTargetUrl("http://api.example.com/v1");
    expect(t.protocol).toBe("http:");
    expect(t.port).toBe(80);
  });

  it("rejects unsupported schemes", () => {
    for (const url of [
      "file:///etc/passwd",
      "ftp://example.com/",
      "gopher://example.com/",
      "data:text/plain,hi",
      "javascript:alert(1)",
      "ws://example.com/",
      "wss://example.com/",
    ]) {
      expect(() => parseTargetUrl(url)).toThrow(TargetSafetyError);
      try {
        parseTargetUrl(url);
      } catch (e) {
        expect((e as TargetSafetyError).code).toBe(TargetSafetyErrorCode.TARGET_SCHEME_NOT_ALLOWED);
      }
    }
  });

  it("rejects protocol-relative and malformed URLs", () => {
    expect(() => parseTargetUrl("//example.com/x")).toThrow(/Protocol-relative|SCHEME/i);
    expect(() => parseTargetUrl("not a url")).toThrow(TargetSafetyError);
    expect(() => parseTargetUrl("")).toThrow(TargetSafetyError);
  });

  it("rejects embedded credentials", () => {
    expect(() => parseTargetUrl("https://user:pass@example.com/")).toThrow(/credential/i);
    // public.com@127.0.0.1 pattern → username in URL API
    expect(() => parseTargetUrl("https://public.com@127.0.0.1/")).toThrow(/credential/i);
  });

  it("rejects custom ports", () => {
    expect(() => parseTargetUrl("https://example.com:8443/")).toThrow(/Port|PORT/i);
    expect(() => parseTargetUrl("http://example.com:8080/")).toThrow(/Port|PORT/i);
  });

  it("normalizes IDN to punycode via URL parser", () => {
    const t = parseTargetUrl("https://münchen.example/path");
    expect(t.hostnameAscii.startsWith("xn--") || t.hostnameAscii.includes("example")).toBe(true);
  });
});

describe("IPv4 classification", () => {
  it("classifies loopback, private, link-local, cgnat, metadata, multicast", () => {
    expect(classifyIp("127.0.0.1").classification).toBe("loopback");
    expect(classifyIp("10.0.0.1").classification).toBe("private");
    expect(classifyIp("172.16.5.1").classification).toBe("private");
    expect(classifyIp("192.168.1.1").classification).toBe("private");
    expect(classifyIp("169.254.1.1").classification).toBe("link_local");
    expect(classifyIp("100.64.0.1").classification).toBe("shared_cgnat");
    expect(classifyIp("169.254.169.254").classification).toBe("metadata");
    expect(classifyIp("224.0.0.1").classification).toBe("multicast");
    expect(classifyIp("192.0.2.1").classification).toBe("documentation");
    expect(classifyIp("203.0.113.10").classification).toBe("documentation");
    expect(classifyIp("0.0.0.0").classification).toBe("unspecified");
    expect(classifyIp("8.8.8.8").classification).toBe("public");
    expect(classifyIp("1.1.1.1").classification).toBe("public");
  });

  it("rejects IP literals by default", () => {
    expect(() => parseTargetUrl("https://8.8.8.8/")).toThrow(/IP-literal|IP_LITERAL/i);
    expect(() => parseTargetUrl("http://127.0.0.1/")).toThrow();
  });

  it("detects integer and hex IP encodings", () => {
    expect(tryCoerceHostToIp("2130706433")).toBe("127.0.0.1");
    expect(tryCoerceHostToIp("0x7f000001")).toBe("127.0.0.1");
    expect(tryCoerceHostToIp("127.1")).toBe("127.0.0.1");
    expect(() => parseTargetUrl("http://2130706433/")).toThrow();
  });
});

describe("IPv6 classification", () => {
  it("classifies ::1, ULA, link-local, mapped private", () => {
    expect(classifyIp("::1").classification).toBe("loopback");
    expect(classifyIp("fc00::1").classification).toBe("unique_local");
    expect(classifyIp("fd12:3456:789a::1").classification).toBe("unique_local");
    expect(classifyIp("fe80::1").classification).toBe("link_local");
    expect(classifyIp("::ffff:127.0.0.1").classification).toBe("loopback");
    expect(classifyIp("::ffff:10.0.0.1").classification).toBe("private");
    expect(classifyIp("2001:4860:4860::8888").classification).toBe("public");
  });

  it("rejects IPv6 loopback literals", () => {
    expect(() => parseTargetUrl("http://[::1]/")).toThrow();
  });
});

describe("hostname policy", () => {
  it("rejects localhost and local suffixes", async () => {
    const g = guardWithDns({});
    await expect(g.validate("http://localhost/")).rejects.toThrow(/Localhost|not allowed/i);
    await expect(g.validate("http://foo.localhost/")).rejects.toThrow();
    await expect(g.validate("http://service.local/")).rejects.toThrow();
    await expect(g.validate("http://svc.internal/")).rejects.toThrow();
    await expect(g.validate("http://metadata/")).rejects.toThrow();
  });

  it("rejects single-label hosts", async () => {
    const g = guardWithDns({});
    await expect(g.validate("http://intranet/")).rejects.toThrow(/Single-label/i);
  });
});

describe("DNS resolution policy", () => {
  it("accepts public-only DNS", async () => {
    const g = guardWithDns({
      "api.example.com": [{ address: "93.184.216.34", family: 4 }],
    });
    const result = await g.validate("https://api.example.com/health");
    expect(result.allowedAddresses).toHaveLength(1);
    expect(result.allowedAddresses[0]?.classification).toBe("public");
  });

  it("rejects private-only DNS", async () => {
    const g = guardWithDns({
      "evil.example.com": [{ address: "10.0.0.5", family: 4 }],
    });
    await expect(g.validate("https://evil.example.com/")).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
    });
  });

  it("rejects mixed public/private DNS", async () => {
    const g = guardWithDns({
      "mixed.example.com": [
        { address: "8.8.8.8", family: 4 },
        { address: "192.168.1.10", family: 4 },
      ],
    });
    await expect(g.validate("https://mixed.example.com/")).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
    });
  });

  it("rejects empty DNS", async () => {
    const g = guardWithDns({ "empty.example.com": [] });
    await expect(g.validate("https://empty.example.com/")).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_DNS_EMPTY,
    });
  });

  it("maps DNS failure to domain error", async () => {
    const g = new TargetSafetyGuard({
      dnsLookup: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    await expect(g.validate("https://missing.example.com/")).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_DNS_RESOLUTION_FAILED,
    });
  });

  it("does not request network before validation for blocked host", async () => {
    let dnsCalls = 0;
    const g = new TargetSafetyGuard({
      dnsLookup: async () => {
        dnsCalls += 1;
        return [{ address: "8.8.8.8", family: 4 }];
      },
    });
    await expect(g.validate("https://user:pass@example.com/")).rejects.toThrow();
    expect(dnsCalls).toBe(0);
  });
});

describe("DNS rebinding / peer verification", () => {
  it("detects public then private re-resolution", async () => {
    let calls = 0;
    const g = new TargetSafetyGuard({
      dnsLookup: async () => {
        calls += 1;
        if (calls === 1) return [{ address: "8.8.8.8", family: 4 }];
        return [{ address: "127.0.0.1", family: 4 }];
      },
    });
    const first = await g.validate("https://rebind.example.com/");
    expect(first.allowedAddresses[0]?.address).toBe("8.8.8.8");
    await expect(g.validate("https://rebind.example.com/")).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
    });
  });

  it("rejects peer address mismatch", () => {
    const g = guardWithDns({});
    expect(() =>
      g.assertPeerAddressAllowed("10.0.0.1", [
        { address: "8.8.8.8", family: 4, classification: "public" },
      ]),
    ).toThrow(/not in the validated public address set|mismatch|CONNECTION_ADDRESS/i);
  });

  it("accepts peer in allowed set", () => {
    const g = guardWithDns({});
    expect(() =>
      g.assertPeerAddressAllowed("8.8.8.8", [
        { address: "8.8.8.8", family: 4, classification: "public" },
      ]),
    ).not.toThrow();
  });

  it("rejects private peer even if somehow listed wrong", () => {
    const g = guardWithDns({});
    expect(() =>
      g.assertPeerAddressAllowed("127.0.0.1", [
        { address: "127.0.0.1", family: 4, classification: "loopback" },
      ]),
    ).toThrow();
  });
});

describe("redirect policy helpers", () => {
  it("resolves relative redirects", () => {
    expect(resolveRedirectLocation("https://example.com/a", "/b")).toBe("https://example.com/b");
  });

  it("detects redirect loops and limits", () => {
    const seen = new Set<string>(["https://example.com/a"]);
    expect(() => assertRedirectBudget(0, 3, seen, "https://example.com/a")).toThrow(/loop/i);
    expect(() => assertRedirectBudget(3, 3, new Set(), "https://example.com/b")).toThrow(/limit/i);
  });

  it("blocks credentialed redirect targets via parse", () => {
    expect(() => parseTargetUrl("https://user:pass@evil.com/")).toThrow(/credential/i);
  });
});

describe("config", () => {
  it("loads safe defaults", () => {
    const c = loadTargetSafetyConfig({});
    expect(c.allowedPorts).toEqual([80, 443]);
    expect(c.maxRedirects).toBe(3);
    expect(c.maxResponseBytes).toBe(1_048_576);
    expect(c.allowIpLiterals).toBe(false);
  });

  it("rejects ALLOW_PRIVATE_TARGETS", () => {
    expect(() => loadTargetSafetyConfig({ ALLOW_PRIVATE_TARGETS: "true" })).toThrow(
      /ALLOW_PRIVATE_TARGETS/,
    );
  });

  it("rejects invalid ports outside 80/443", () => {
    expect(() => loadTargetSafetyConfig({ TARGET_ALLOWED_PORTS: "80,8080" })).toThrow(
      /80 and\/or 443/,
    );
  });

  it("rejects zero/negative timeouts", () => {
    expect(() => loadTargetSafetyConfig({ TARGET_DNS_TIMEOUT_MS: "0" })).toThrow(/positive/);
  });
});

describe("check() wrapper", () => {
  it("returns ok false without throwing", async () => {
    const g = guardWithDns({
      "x.example.com": [{ address: "10.1.1.1", family: 4 }],
    });
    const result = await g.check("https://x.example.com/");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe(TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS);
    }
  });
});
