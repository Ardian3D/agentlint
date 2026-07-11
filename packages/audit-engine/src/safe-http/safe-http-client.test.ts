import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { createStaticDnsLookup } from "../target-guard/dns-resolver.js";
import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import { SafeHttpClient } from "./safe-http-client.js";
import { readBoundedBody } from "./bounded-response-reader.js";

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
});

describe("SafeHttpClient guard-first behavior", () => {
  it("never calls transport when URL fails guard", async () => {
    const transportRequest = vi.fn();
    const client = new SafeHttpClient({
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
    const client = new SafeHttpClient({
      dnsLookup: createStaticDnsLookup({
        "api.example.com": [{ address: "93.184.216.34", family: 4 }],
      }),
      transportRequest,
    });
    await expect(
      client.request({ url: "https://api.example.com/", method: "DELETE" as "GET" }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_METHOD_NOT_ALLOWED });
    expect(transportRequest).not.toHaveBeenCalled();
  });

  it("rejects oversized request body", async () => {
    const client = new SafeHttpClient({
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
    }));
    const client = new SafeHttpClient({
      dnsLookup: createStaticDnsLookup({
        "api.example.com": [{ address: "93.184.216.34", family: 4 }],
      }),
      transportRequest,
    });
    const res = await client.request({ url: "https://api.example.com/health" });
    expect(transportRequest).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(res.body.toString()).toBe('{"ok":true}');
    expect(res.peerAddress).toBe("93.184.216.34");
    expect(res.validated.allowedAddresses[0]?.address).toBe("93.184.216.34");
  });

  it("rejects when transport peer mismatches allowed set", async () => {
    const client = new SafeHttpClient({
      dnsLookup: createStaticDnsLookup({
        "api.example.com": [{ address: "93.184.216.34", family: 4 }],
      }),
      transportRequest: async () => ({
        statusCode: 200,
        headers: {},
        bodyStream: Readable.from([Buffer.from("x")]),
        peerAddress: "10.0.0.1",
      }),
    });
    await expect(client.request({ url: "https://api.example.com/" })).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH,
    });
  });

  it("follows safe redirects with re-validation", async () => {
    let call = 0;
    const transportRequest = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return {
          statusCode: 302,
          headers: { location: "https://b.example.com/final" },
          bodyStream: Readable.from([Buffer.from("")]),
          peerAddress: "1.1.1.1",
        };
      }
      return {
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        bodyStream: Readable.from([Buffer.from("done")]),
        peerAddress: "1.0.0.1",
      };
    });
    const client = new SafeHttpClient({
      dnsLookup: createStaticDnsLookup({
        "a.example.com": [{ address: "1.1.1.1", family: 4 }],
        "b.example.com": [{ address: "1.0.0.1", family: 4 }],
      }),
      transportRequest,
    });
    const res = await client.request({
      url: "https://a.example.com/start",
      followRedirects: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.redirectChain).toHaveLength(1);
    expect(res.finalUrl).toContain("b.example.com");
    expect(transportRequest).toHaveBeenCalledTimes(2);
  });

  it("blocks redirect to host that resolves private", async () => {
    const client = new SafeHttpClient({
      dnsLookup: createStaticDnsLookup({
        "a.example.com": [{ address: "1.1.1.1", family: 4 }],
        "evil.example.com": [{ address: "169.254.169.254", family: 4 }],
      }),
      transportRequest: async () => ({
        statusCode: 302,
        headers: { location: "https://evil.example.com/meta" },
        bodyStream: Readable.from([Buffer.from("")]),
        peerAddress: "1.1.1.1",
      }),
    });
    await expect(
      client.request({ url: "https://a.example.com/", followRedirects: true }),
    ).rejects.toMatchObject({
      code: TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
    });
  });
});
