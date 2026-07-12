import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { createStaticDnsLookup, raceDnsLookup } from "../target-guard/dns-resolver.js";
import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import { createSafeHttpClientForTests } from "./testing/create-test-client.js";
import { createSafeHttpClient } from "./safe-http-client.js";
import { readBoundedBody } from "./bounded-response-reader.js";
import { buildOutboundRequestHeaders } from "./request-headers.js";
import { RequestDeadline } from "./deadline.js";
import { destroyResponseStream } from "./destroy-stream.js";
import {
  assertIdentityContentEncoding,
  filterSafeResponseHeaders,
  sanitizeRedirectLocationHeader,
} from "./response-headers.js";
import { sanitizeRedirectTargetMeta } from "../target-guard/redirect-policy.js";
import { parseTargetUrl } from "../target-guard/parse-target-url.js";
import * as publicApi from "../index.js";
import type { TransportFn } from "./testing/create-test-client.js";

function mockTransport(impl: TransportFn | undefined) {
  return createSafeHttpClientForTests({
    dnsLookup: createStaticDnsLookup({
      "api.example.com": [{ address: "93.184.216.34", family: 4 }],
      "a.example.com": [{ address: "1.1.1.1", family: 4 }],
      "b.example.com": [{ address: "1.0.0.1", family: 4 }],
      "evil.example.com": [{ address: "169.254.169.254", family: 4 }],
    }),
    transportRequest: impl,
    verifyPeer: (peer, allowed) => {
      if (!allowed.some((a) => a.address === peer)) {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH,
          "peer mismatch",
        );
      }
    },
  });
}

describe("bounded response reader", () => {
  it("accepts body under limit", async () => {
    const stream = Readable.from([Buffer.from("hello")]);
    const { byteLength } = await readBoundedBody(stream, 100);
    expect(byteLength).toBe(5);
  });

  it("rejects body over limit", async () => {
    const stream = Readable.from([Buffer.alloc(50, 1), Buffer.alloc(60, 2)]);
    await expect(readBoundedBody(stream, 100)).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_RESPONSE_TOO_LARGE,
    });
  });

  it("aborts on total deadline signal", async () => {
    const ac = new AbortController();
    const stream = new Readable({
      read() {
        /* never push */
      },
    });
    const p = readBoundedBody(stream, 1_000_000, { bodyTimeoutMs: 60_000, signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_TIMEOUT });
  });
});

describe("RequestDeadline", () => {
  it("caps phase timeout by remaining total", () => {
    const d = new RequestDeadline(1000, 1_000_000);
    expect(d.phaseTimeoutMs(5000, 1_000_600)).toBe(400);
  });

  it("throws when expired", () => {
    const d = new RequestDeadline(100, 1000);
    expect(() => d.assertNotExpired(1200)).toThrow(/deadline/i);
  });
});

describe("request header allowlist", () => {
  const base = { host: "example.com", userAgent: "AgentLint/1.0" };

  it.each([
    "Host",
    "hOsT",
    "COOKIE",
    "cOoKiE",
    "Authorization",
    "Proxy-Authorization",
    "Transfer-Encoding",
    "Connection",
  ])("blocks %s", (name) => {
    expect(() =>
      buildOutboundRequestHeaders({
        ...base,
        callerHeaders: { [name]: "evil" },
      }),
    ).toThrow(/not allowed|allowlist/i);
  });

  it("forwards allowed headers and sets server-controlled fields", () => {
    const { headers } = buildOutboundRequestHeaders({
      ...base,
      callerHeaders: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Request-Id": "r1",
      },
    });
    expect(headers.accept).toBe("application/json");
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["x-request-id"]).toBe("r1");
    expect(headers.host).toBe("example.com");
    expect(headers["user-agent"]).toBe("AgentLint/1.0");
    expect(headers["accept-encoding"]).toBe("identity");
  });
});

describe("response headers / compression policy A", () => {
  it("drops set-cookie and sanitizes location", () => {
    const filtered = filterSafeResponseHeaders({
      "set-cookie": "sid=secret",
      location: "https://user:pass@evil.com/x?token=abc#f",
      "content-type": "text/plain",
    });
    expect(filtered["set-cookie"]).toBeUndefined();
    expect(String(filtered.location)).not.toContain("token");
    expect(String(filtered.location)).not.toContain("pass");
    expect(filtered["content-type"]).toBe("text/plain");
  });

  it("rejects non-identity content-encoding", () => {
    expect(() => assertIdentityContentEncoding({ "content-encoding": "gzip" })).toThrow(
      /Content-Encoding|identity/i,
    );
  });

  it("sanitizeRedirectLocationHeader never keeps query", () => {
    expect(sanitizeRedirectLocationHeader("https://ex.com/a?token=1")).not.toContain("token");
  });
});

describe("redirect metadata sanitization", () => {
  it("never stores credentialed or query-bearing redirect targets raw", () => {
    const meta = sanitizeRedirectTargetMeta(
      "https://user:pass@evil.com/path?token=secret#frag",
      { allowedPorts: [80, 443], allowIpLiterals: false },
      parseTargetUrl,
    );
    expect(meta).not.toContain("token");
    expect(meta).not.toContain("pass");
    expect(meta).not.toContain("user");
    expect(meta).not.toContain("#");
  });

  it("uses placeholder for malformed location", () => {
    const meta = sanitizeRedirectTargetMeta(
      "::::",
      { allowedPorts: [80, 443], allowIpLiterals: false },
      parseTargetUrl,
    );
    expect(meta).toBe("[invalid-redirect-location]");
  });

  it("sanitizes unsupported scheme without storing raw query/userinfo", () => {
    const meta = sanitizeRedirectTargetMeta(
      "ftp://user:secret@files.example.com/path?token=abc#frag",
      { allowedPorts: [80, 443], allowIpLiterals: false },
      parseTargetUrl,
    );
    expect(meta).not.toContain("token");
    expect(meta).not.toContain("secret");
    expect(meta).not.toContain("user");
    expect(meta).not.toContain("#");
    expect(meta).toMatch(/^ftp:\/\/files\.example\.com\//);
  });
});

describe("SafeHttpClient guard-first + hardening", () => {
  it("never calls transport when URL fails guard", async () => {
    const transportRequest = vi.fn();
    const client = createSafeHttpClientForTests({
      dnsLookup: createStaticDnsLookup({}),
      transportRequest,
    });
    await expect(client.request({ url: "https://127.0.0.1/" })).rejects.toBeInstanceOf(
      TargetSafetyError,
    );
    expect(transportRequest).not.toHaveBeenCalled();
  });

  it("rejects disallowed methods before transport", async () => {
    const transportRequest = vi.fn();
    const client = mockTransport(transportRequest);
    await expect(
      client.request({ url: "https://api.example.com/", method: "DELETE" as "GET" }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_METHOD_NOT_ALLOWED });
    expect(transportRequest).not.toHaveBeenCalled();
  });

  it("rejects oversized request body", async () => {
    const client = createSafeHttpClientForTests({
      dnsLookup: createStaticDnsLookup({
        "api.example.com": [{ address: "93.184.216.34", family: 4 }],
      }),
      config: { maxRequestBodyBytes: 10 },
      transportRequest: vi.fn(),
    });
    await expect(
      client.request({
        url: "https://api.example.com/",
        method: "POST",
        body: "x".repeat(50),
      }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_REQUEST_BODY_TOO_LARGE });
  });

  it("invokes transport only after successful validation", async () => {
    const transportRequest = vi.fn(async () => ({
      statusCode: 200,
      headers: { "content-type": "application/json" },
      bodyStream: Readable.from([Buffer.from('{"ok":true}')]),
      peerAddress: "93.184.216.34",
      abort: vi.fn(),
    }));
    const client = mockTransport(transportRequest);
    const res = await client.request({ url: "https://api.example.com/health" });
    expect(transportRequest).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(res.body.toString()).toBe('{"ok":true}');
  });

  it("rejects when transport peer mismatches allowed set", async () => {
    const client = mockTransport(async () => ({
      statusCode: 200,
      headers: {},
      bodyStream: Readable.from([Buffer.from("x")]),
      peerAddress: "10.0.0.1",
      abort: vi.fn(),
    }));
    await expect(client.request({ url: "https://api.example.com/" })).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH,
    });
  });

  it("follows safe GET redirects without hanging on redirect body", async () => {
    let call = 0;
    const neverEnding = new Readable({
      read() {
        /* never ends — hang regression */
      },
    });
    const abort = vi.fn(() => {
      destroyResponseStream(neverEnding);
    });
    const transportRequest = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return {
          statusCode: 302,
          headers: { location: "https://b.example.com/final" },
          bodyStream: neverEnding,
          peerAddress: "1.1.1.1",
          abort,
        };
      }
      return {
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        bodyStream: Readable.from([Buffer.from("done")]),
        peerAddress: "1.0.0.1",
        abort: vi.fn(),
      };
    });
    const client = mockTransport(transportRequest);
    const res = await Promise.race([
      client.request({ url: "https://a.example.com/start", followRedirects: true }),
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error("redirect hang regression")), 500),
      ),
    ]);
    expect(res.statusCode).toBe(200);
    expect(res.redirectChain).toHaveLength(1);
    expect(res.redirectChain[0]?.to).not.toContain("?");
    expect(transportRequest).toHaveBeenCalledTimes(2);
    expect(abort).toHaveBeenCalled();
  }, 2000);

  it("does not follow POST redirects (single transport call)", async () => {
    const transportRequest = vi.fn(async () => ({
      statusCode: 302,
      headers: { location: "https://b.example.com/next" },
      bodyStream: Readable.from([Buffer.from("body")]),
      peerAddress: "1.1.1.1",
      abort: vi.fn(),
    }));
    const client = mockTransport(transportRequest);
    await expect(
      client.request({
        url: "https://a.example.com/",
        method: "POST",
        body: "{}",
        followRedirects: true,
      }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_POST_REDIRECT_NOT_ALLOWED });
    expect(transportRequest).toHaveBeenCalledTimes(1);
  });

  it("blocks redirect to host that resolves private", async () => {
    const client = mockTransport(async () => ({
      statusCode: 302,
      headers: { location: "https://evil.example.com/meta" },
      bodyStream: Readable.from([Buffer.from("")]),
      peerAddress: "1.1.1.1",
      abort: vi.fn(),
    }));
    await expect(
      client.request({ url: "https://a.example.com/", followRedirects: true }),
    ).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
    });
  });

  it("enforces hard total deadline on a slow single hop", async () => {
    const transportRequest = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 250));
      return {
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        bodyStream: Readable.from([Buffer.from("late")]),
        peerAddress: "1.1.1.1",
        abort: vi.fn(),
      };
    });
    const client = createSafeHttpClientForTests({
      dnsLookup: createStaticDnsLookup({
        "a.example.com": [{ address: "1.1.1.1", family: 4 }],
      }),
      config: {
        totalTimeoutMs: 80,
        requestTimeoutMs: 5000,
        headersTimeoutMs: 5000,
        bodyTimeoutMs: 5000,
        connectTimeoutMs: 5000,
        dnsTimeoutMs: 5000,
      },
      transportRequest,
      verifyPeer: () => undefined,
    });
    await expect(client.request({ url: "https://a.example.com/" })).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_TIMEOUT,
    });
  }, 3000);

  it("does not reset total deadline across multi-redirect hops", async () => {
    let call = 0;
    const transportRequest = vi.fn(async () => {
      call += 1;
      // Each hop burns ~60ms; total budget 100ms so hop 2+ must hit deadline
      await new Promise((r) => setTimeout(r, 60));
      if (call < 3) {
        return {
          statusCode: 302,
          headers: {
            location: call === 1 ? "https://b.example.com/h2" : "https://b.example.com/h3",
          },
          bodyStream: new Readable({
            read() {
              /* never-ending redirect body */
            },
          }),
          peerAddress: call === 1 ? "1.1.1.1" : "1.0.0.1",
          abort: vi.fn(),
        };
      }
      return {
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        bodyStream: Readable.from([Buffer.from("should-not-reach")]),
        peerAddress: "1.0.0.1",
        abort: vi.fn(),
      };
    });
    const client = createSafeHttpClientForTests({
      dnsLookup: createStaticDnsLookup({
        "a.example.com": [{ address: "1.1.1.1", family: 4 }],
        "b.example.com": [{ address: "1.0.0.1", family: 4 }],
      }),
      config: {
        totalTimeoutMs: 100,
        requestTimeoutMs: 5000,
        headersTimeoutMs: 5000,
        bodyTimeoutMs: 5000,
        connectTimeoutMs: 5000,
        dnsTimeoutMs: 5000,
        maxRedirects: 5,
      },
      transportRequest,
      verifyPeer: () => undefined,
    });
    await expect(
      client.request({ url: "https://a.example.com/start", followRedirects: true }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_TIMEOUT });
    // Must not have completed all hops as if deadline reset per hop
    expect(call).toBeLessThan(3);
  }, 3000);

  it("aborts slow final body via total deadline even when bodyTimeout is larger", async () => {
    const stream = new Readable({
      read() {
        /* never pushes — slow body */
      },
    });
    const client = createSafeHttpClientForTests({
      dnsLookup: createStaticDnsLookup({
        "a.example.com": [{ address: "1.1.1.1", family: 4 }],
      }),
      config: {
        totalTimeoutMs: 80,
        bodyTimeoutMs: 60_000,
        requestTimeoutMs: 60_000,
        headersTimeoutMs: 60_000,
        connectTimeoutMs: 60_000,
        dnsTimeoutMs: 60_000,
      },
      transportRequest: async () => ({
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        bodyStream: stream,
        peerAddress: "1.1.1.1",
        abort: vi.fn(),
      }),
      verifyPeer: () => undefined,
    });
    await expect(client.request({ url: "https://a.example.com/" })).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_TIMEOUT,
    });
  }, 3000);

  it("rejects gzip content-encoding under policy A", async () => {
    const client = mockTransport(async () => ({
      statusCode: 200,
      headers: { "content-encoding": "gzip", "content-type": "text/plain" },
      bodyStream: Readable.from([Buffer.from("x")]),
      peerAddress: "93.184.216.34",
      abort: vi.fn(),
    }));
    await expect(client.request({ url: "https://api.example.com/" })).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_CONTENT_ENCODING_NOT_ALLOWED,
    });
  });

  it("blocks blocked request headers case-insensitively", async () => {
    const client = mockTransport(vi.fn());
    await expect(
      client.request({
        url: "https://api.example.com/",
        headers: { Authorization: "Bearer x" },
      }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_HEADER_NOT_ALLOWED });
  });
});

describe("DNS hard deadline enforcement", () => {
  it("times out hanging DNS under total deadline and never calls transport", async () => {
    const transportRequest = vi.fn();
    const hangingDns = vi.fn(
      () =>
        new Promise<Array<{ address: string; family: 4 | 6 }>>(() => {
          /* never resolves */
        }),
    );
    const client = createSafeHttpClientForTests({
      dnsLookup: hangingDns,
      transportRequest,
      config: {
        totalTimeoutMs: 80,
        dnsTimeoutMs: 5000,
        requestTimeoutMs: 5000,
        headersTimeoutMs: 5000,
        bodyTimeoutMs: 5000,
        connectTimeoutMs: 5000,
      },
    });
    const started = Date.now();
    await expect(client.request({ url: "https://hang.example.com/" })).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_TIMEOUT,
    });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(1500);
    expect(transportRequest).not.toHaveBeenCalled();
    expect(hangingDns).toHaveBeenCalled();
  }, 3000);

  it("does not reset total deadline for hanging DNS on redirect hop", async () => {
    let dnsCalls = 0;
    const transportRequest = vi.fn(async () => ({
      statusCode: 302,
      headers: { location: "https://b.example.com/next" },
      bodyStream: Readable.from([Buffer.from("")]),
      peerAddress: "1.1.1.1",
      abort: vi.fn(),
    }));
    const client = createSafeHttpClientForTests({
      dnsLookup: async (hostname) => {
        dnsCalls += 1;
        if (hostname === "a.example.com") {
          return [{ address: "1.1.1.1", family: 4 }];
        }
        // Redirect hop DNS hangs forever
        return new Promise(() => {
          /* never */
        });
      },
      transportRequest,
      verifyPeer: () => undefined,
      config: {
        totalTimeoutMs: 100,
        dnsTimeoutMs: 5000,
        requestTimeoutMs: 5000,
        headersTimeoutMs: 5000,
        bodyTimeoutMs: 5000,
        connectTimeoutMs: 5000,
      },
    });
    const started = Date.now();
    await expect(
      client.request({ url: "https://a.example.com/", followRedirects: true }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_TIMEOUT });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(dnsCalls).toBeGreaterThanOrEqual(2);
    expect(transportRequest).toHaveBeenCalledTimes(1);
  }, 3000);

  it("continues when DNS completes before deadline", async () => {
    const transportRequest = vi.fn(async () => ({
      statusCode: 200,
      headers: { "content-type": "text/plain" },
      bodyStream: Readable.from([Buffer.from("ok")]),
      peerAddress: "1.1.1.1",
      abort: vi.fn(),
    }));
    const client = createSafeHttpClientForTests({
      dnsLookup: async () => {
        await new Promise((r) => setTimeout(r, 20));
        return [{ address: "1.1.1.1", family: 4 as const }];
      },
      transportRequest,
      verifyPeer: () => undefined,
      config: {
        totalTimeoutMs: 2000,
        dnsTimeoutMs: 1000,
      },
    });
    const res = await client.request({ url: "https://a.example.com/" });
    expect(res.statusCode).toBe(200);
    expect(res.body.toString()).toBe("ok");
    expect(transportRequest).toHaveBeenCalledTimes(1);
  });

  it("cleans up raceDnsLookup timer and abort listener", async () => {
    const ac = new AbortController();
    const addSpy = vi.spyOn(ac.signal, "addEventListener");
    const removeSpy = vi.spyOn(ac.signal, "removeEventListener");
    const work = Promise.resolve([{ address: "1.1.1.1", family: 4 as const }]);
    await raceDnsLookup(work, {
      timeoutMs: 500,
      signal: ac.signal,
      hostname: "example.com",
    });
    expect(addSpy).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalled();
    addSpy.mockRestore();
    removeSpy.mockRestore();
  });
});

describe("public API surface", () => {
  it("does not export transport injection helpers or production class hooks from package root", () => {
    expect(publicApi).not.toHaveProperty("createSafeHttpClientForTests");
    expect(publicApi).not.toHaveProperty("performPinnedRequest");
    expect(publicApi).not.toHaveProperty("productionPeerVerify");
    expect(publicApi).not.toHaveProperty("SafeHttpClientImpl");
    expect(publicApi).not.toHaveProperty("SafeHttpClient");
    // createSafeHttpClient must exist; class with createForTests must not
    expect(publicApi).toHaveProperty("createSafeHttpClient");
    expect(publicApi.createSafeHttpClient).toBeTypeOf("function");
    expect(
      (publicApi as { SafeHttpClient?: { createForTests?: unknown } }).SafeHttpClient
        ?.createForTests,
    ).toBeUndefined();

    const client = createSafeHttpClient({
      dnsLookup: createStaticDnsLookup({
        "api.example.com": [{ address: "93.184.216.34", family: 4 }],
      }),
    });
    expect(client.getGuard).toBeTypeOf("function");
    expect(client.request).toBeTypeOf("function");
  });

  it("ignores transportRequest / verifyPeer smuggled into public factory at runtime", async () => {
    const { performPinnedRequest } = await import("./pinned-transport.js");
    const maliciousTransport = vi.fn(async () => {
      throw new Error("injected transport must never run");
    });
    const maliciousPeer = vi.fn(() => {
      throw new Error("injected verifyPeer must never run");
    });
    const client = createSafeHttpClient({
      dnsLookup: createStaticDnsLookup({
        "api.example.com": [{ address: "93.184.216.34", family: 4 }],
      }),
      ...({
        transportRequest: maliciousTransport,
        verifyPeer: maliciousPeer,
      } as object),
    });
    const internal = client as unknown as {
      transportRequest: unknown;
      verifyPeer: unknown;
    };
    expect(internal.transportRequest).toBe(performPinnedRequest);
    expect(internal.transportRequest).not.toBe(maliciousTransport);
    expect(internal.verifyPeer).not.toBe(maliciousPeer);
    expect(maliciousTransport).not.toHaveBeenCalled();
    expect(maliciousPeer).not.toHaveBeenCalled();
  });

  it("package export map only allows root entry (no deep internal modules)", () => {
    const pkgPath = join(dirname(fileURLToPath(import.meta.url)), "../../package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      exports: Record<string, unknown>;
      files?: string[];
    };
    expect(Object.keys(pkg.exports)).toEqual(["."]);
    expect(pkg.exports["./src/safe-http/testing/create-test-client.js"]).toBeUndefined();
    expect(pkg.exports["./dist/safe-http/testing/create-test-client.js"]).toBeUndefined();
    expect(pkg.files?.some((f) => f.includes("!dist/**/testing/**"))).toBe(true);
  });

  it("production build does not emit testing factory modules", () => {
    const distRoot = join(dirname(fileURLToPath(import.meta.url)), "../../dist");
    // After build; if dist missing skip assertion shape but fail if testing leaked
    if (!existsSync(distRoot)) {
      // typecheck/build runs in CI validation; structure still asserted above
      return;
    }
    expect(existsSync(join(distRoot, "safe-http/testing"))).toBe(false);
    expect(existsSync(join(distRoot, "safe-http/testing/create-test-client.js"))).toBe(false);
    // Public index must not re-export test factory symbol
    const indexJs = readFileSync(join(distRoot, "index.js"), "utf8");
    expect(indexJs).not.toMatch(/createSafeHttpClientForTests/);
    expect(indexJs).not.toMatch(/createForTests/);
  });
});
