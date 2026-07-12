/**
 * Low-level transport integration tests.
 * Local loopback servers + membership-only peer verify (test harness only).
 * Does NOT weaken production TargetSafetyGuard / no ALLOW_PRIVATE_TARGETS.
 */
import http from "node:http";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { performPinnedRequest } from "./pinned-transport.js";
import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import type { ResolvedAddress } from "../target-guard/types.js";
import { readBoundedBody } from "./bounded-response-reader.js";

const loopbackAllowed: ResolvedAddress[] = [
  { address: "127.0.0.1", family: 4, classification: "loopback" },
];

function testPeerVerify(peer: string, allowed: ResolvedAddress[]): void {
  const normalized = peer.replace(/^::ffff:/, "");
  if (!allowed.some((a) => a.address === normalized || a.address === peer)) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH,
      "peer not in allowed set",
    );
  }
}

let servers: Array<http.Server | https.Server> = [];
let tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    servers.map(
      (s) =>
        new Promise<void>((resolve) => {
          s.close(() => resolve());
        }),
    ),
  );
  servers = [];
  for (const dir of tempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  tempDirs = [];
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;
  delete process.env.http_proxy;
  delete process.env.https_proxy;
});

function listen(server: http.Server | https.Server): Promise<number> {
  servers.push(server);
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") resolve(addr.port);
      else reject(new Error("no port"));
    });
  });
}

function tryCreateSelfSigned(): { key: string; cert: string } | null {
  try {
    const dir = mkdtempSync(join(tmpdir(), "agentlint-tls-"));
    tempDirs.push(dir);
    const keyPath = join(dir, "key.pem");
    const certPath = join(dir, "cert.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-days",
        "1",
        "-nodes",
        "-subj",
        "/CN=localhost",
      ],
      { stdio: "ignore", timeout: 10_000 },
    );
    return { key: readFileSync(keyPath, "utf8"), cert: readFileSync(certPath, "utf8") };
  } catch {
    return null;
  }
}

describe("pinned transport real sockets", () => {
  it("connects to pinned 127.0.0.1 and verifies remoteAddress", async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    });
    const port = await listen(server);

    const result = await performPinnedRequest({
      targetHref: `http://127.0.0.1:${port}/`,
      protocol: "http:",
      hostname: "127.0.0.1",
      port,
      method: "GET",
      headers: {
        host: `127.0.0.1:${port}`,
        "user-agent": "AgentLint/1.0",
        "accept-encoding": "identity",
      },
      allowedAddresses: loopbackAllowed,
      connectTimeoutMs: 2000,
      headersTimeoutMs: 2000,
      requestTimeoutMs: 2000,
      verifyPeer: testPeerVerify,
    });

    expect(result.statusCode).toBe(200);
    expect(result.peerAddress.replace(/^::ffff:/, "")).toBe("127.0.0.1");
    const body = await readBoundedBody(result.bodyStream, 1024, { bodyTimeoutMs: 1000 });
    expect(body.body.toString()).toBe("ok");
    result.abort();
  });

  it("rejects when peer verification fails on real socket", async () => {
    const server = http.createServer((_req, res) => {
      res.end("x");
    });
    const port = await listen(server);

    await expect(
      performPinnedRequest({
        targetHref: `http://127.0.0.1:${port}/`,
        protocol: "http:",
        hostname: "127.0.0.1",
        port,
        method: "GET",
        headers: { host: `127.0.0.1:${port}`, "user-agent": "AgentLint/1.0" },
        // Pin connect to loopback, but peer verify always rejects (mismatch simulation)
        allowedAddresses: loopbackAllowed,
        connectTimeoutMs: 2000,
        headersTimeoutMs: 2000,
        requestTimeoutMs: 2000,
        verifyPeer: (peer) => {
          throw new TargetSafetyError(
            TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH,
            `peer ${peer} rejected by policy`,
          );
        },
      }),
    ).rejects.toMatchObject({ code: TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH });
  });

  it("rejects untrusted/self-signed TLS (SNI hostname preserved)", async () => {
    const material = tryCreateSelfSigned();
    if (!material) {
      // openssl not available — skip without failing CI
      return;
    }
    const server = https.createServer({ key: material.key, cert: material.cert }, (_req, res) => {
      res.end("secure");
    });
    const port = await listen(server);

    await expect(
      performPinnedRequest({
        targetHref: `https://127.0.0.1:${port}/`,
        protocol: "https:",
        hostname: "localhost", // SNI
        port,
        method: "GET",
        headers: { host: `localhost:${port}`, "user-agent": "AgentLint/1.0" },
        allowedAddresses: loopbackAllowed,
        connectTimeoutMs: 3000,
        headersTimeoutMs: 3000,
        requestTimeoutMs: 3000,
        verifyPeer: testPeerVerify,
      }),
    ).rejects.toThrow();
  });

  it("does not honor HTTP_PROXY / HTTPS_PROXY env for pinned connects", async () => {
    process.env.HTTP_PROXY = "http://127.0.0.1:9";
    process.env.HTTPS_PROXY = "http://127.0.0.1:9";
    process.env.http_proxy = "http://127.0.0.1:9";
    process.env.https_proxy = "http://127.0.0.1:9";

    const server = http.createServer((_req, res) => {
      res.end("direct");
    });
    const port = await listen(server);

    const result = await performPinnedRequest({
      targetHref: `http://127.0.0.1:${port}/`,
      protocol: "http:",
      hostname: "127.0.0.1",
      port,
      method: "GET",
      headers: { host: `127.0.0.1:${port}`, "user-agent": "AgentLint/1.0" },
      allowedAddresses: loopbackAllowed,
      connectTimeoutMs: 2000,
      headersTimeoutMs: 2000,
      requestTimeoutMs: 2000,
      verifyPeer: testPeerVerify,
    });
    const body = await readBoundedBody(result.bodyStream, 100, { bodyTimeoutMs: 1000 });
    expect(body.body.toString()).toBe("direct");
    result.abort();
  });
});
