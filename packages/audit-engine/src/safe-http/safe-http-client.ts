import http from "node:http";
import https from "node:https";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import {
  TargetSafetyGuard,
  type TargetSafetyGuardOptions,
} from "../target-guard/target-safety-guard.js";
import { ALLOWED_METHODS } from "../target-guard/constants.js";
import {
  assertRedirectBudget,
  resolveRedirectLocation,
  sanitizeRedirectUrlForMeta,
} from "../target-guard/redirect-policy.js";
import { parseTargetUrl } from "../target-guard/parse-target-url.js";
import type { HttpMethod, RedirectHopMeta, ResolvedAddress } from "../target-guard/types.js";
import { readBoundedBody } from "./bounded-response-reader.js";
import { buildTimeoutBudget } from "./timeout-policy.js";
import type { SafeHttpRequest, SafeHttpResponse } from "./types.js";

export type SafeHttpClientOptions = TargetSafetyGuardOptions & {
  /**
   * Test-only: inject a low-level request implementation.
   * Must not be wired to production public APIs.
   */
  transportRequest?: typeof performPinnedRequest;
};

type TransportRequest = typeof performPinnedRequest;

/**
 * Safe HTTP client foundation for Phase 4+.
 *
 * Transport: Node.js `http`/`https` with custom `createConnection` that:
 * 1. Connects only to a pre-validated public IP
 * 2. Sets TLS SNI / servername to the original hostname
 * 3. Enforces rejectUnauthorized: true (never false)
 * 4. Verifies socket.remoteAddress against the allowed address set
 *
 * Redirects are manual (http agent maxRedirects not used). Environment proxies
 * are not used (no global-agent / ProxyAgent).
 */
export class SafeHttpClient {
  private readonly guard: TargetSafetyGuard;
  private readonly transportRequest: TransportRequest;

  constructor(options: SafeHttpClientOptions = {}) {
    this.guard = new TargetSafetyGuard(options);
    this.transportRequest = options.transportRequest ?? performPinnedRequest;
  }

  getGuard(): TargetSafetyGuard {
    return this.guard;
  }

  async request(input: SafeHttpRequest): Promise<SafeHttpResponse> {
    const config = this.guard.getConfig();
    const method = (input.method ?? "GET").toUpperCase() as HttpMethod;
    if (!(ALLOWED_METHODS as readonly string[]).includes(method)) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_METHOD_NOT_ALLOWED,
        `HTTP method ${method} is not allowed`,
      );
    }

    if (input.body && method === "GET") {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_METHOD_NOT_ALLOWED,
        "GET requests must not include a body",
      );
    }

    if (input.body) {
      const size = Buffer.byteLength(input.body);
      if (size > config.maxRequestBodyBytes) {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_REQUEST_BODY_TOO_LARGE,
          "Request body exceeds maximum size",
          { maxRequestBodyBytes: config.maxRequestBodyBytes },
        );
      }
    }

    const followRedirects = input.followRedirects === true;
    const maxRedirects = config.maxRedirects;
    const seen = new Set<string>();
    const redirectChain: RedirectHopMeta[] = [];

    let currentUrl = input.url;
    const started = Date.now();
    let lastDnsMs: number | null = null;
    let hop = 0;
    const budget = buildTimeoutBudget(config);

    while (true) {
      if (Date.now() - started > budget.totalMs) {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_TIMEOUT,
          "Total request time exceeded",
        );
      }

      const dnsStarted = Date.now();
      // ALWAYS validate before any request (including redirects) — re-resolve DNS each hop
      const validation = await this.guard.validate(currentUrl);
      lastDnsMs = Date.now() - dnsStarted;

      const { target, allowedAddresses } = validation;
      seen.add(target.normalizedHref);

      const headers: Record<string, string> = {
        "user-agent": config.userAgent,
        accept: "*/*",
        host: defaultPortHost(target.hostnameAscii, target.port, target.protocol),
        ...(input.headers ?? {}),
      };
      delete headers.cookie;
      delete headers.Cookie;
      delete headers.authorization;
      delete headers.Authorization;

      let transportResult: Awaited<ReturnType<TransportRequest>>;
      try {
        transportResult = await this.transportRequest({
          targetHref: target.normalizedHref,
          protocol: target.protocol,
          hostname: target.hostnameAscii,
          port: target.port,
          method,
          headers,
          body: hop === 0 ? input.body : undefined,
          allowedAddresses,
          connectTimeoutMs: config.connectTimeoutMs,
          headersTimeoutMs: Math.min(config.headersTimeoutMs, budget.requestMs),
          requestTimeoutMs: budget.requestMs,
          guard: this.guard,
        });
      } catch (error) {
        throw mapTransportError(error);
      }

      const { statusCode, headers: resHeaders, bodyStream, peerAddress } = transportResult;

      this.guard.assertPeerAddressAllowed(peerAddress, allowedAddresses);

      const location = getHeader(resHeaders, "location");
      const isRedirect = statusCode >= 300 && statusCode < 400 && Boolean(location);

      if (isRedirect && location && followRedirects) {
        const nextUrl = resolveRedirectLocation(target.normalizedHref, location);
        assertRedirectBudget(hop, maxRedirects, seen, nextUrl);

        let toMeta = nextUrl;
        try {
          const nextTarget = parseTargetUrl(nextUrl, {
            allowedPorts: config.allowedPorts,
            allowIpLiterals: config.allowIpLiterals,
          });
          toMeta = sanitizeRedirectUrlForMeta(nextTarget);
        } catch {
          // next loop validate will throw
        }

        redirectChain.push({
          from: sanitizeRedirectUrlForMeta(target),
          to: toMeta,
          statusCode,
        });

        bodyStream.resume();
        await new Promise<void>((resolve) => {
          bodyStream.on("end", () => resolve());
          bodyStream.on("error", () => resolve());
        });

        currentUrl = nextUrl;
        hop += 1;
        continue;
      }

      const { body, byteLength } = await readBoundedBody(bodyStream, config.maxResponseBytes, {
        bodyTimeoutMs: config.bodyTimeoutMs,
      });

      return {
        statusCode,
        headers: resHeaders,
        body,
        bodyByteLength: byteLength,
        truncated: false,
        finalUrl: target.normalizedHref,
        redirectChain,
        timings: { dnsMs: lastDnsMs, totalMs: Date.now() - started },
        validated: validation,
        peerAddress,
        contentType: getHeader(resHeaders, "content-type"),
      };
    }
  }
}

function defaultPortHost(hostname: string, port: number, protocol: "http:" | "https:"): string {
  const isDefault =
    (protocol === "https:" && port === 443) || (protocol === "http:" && port === 80);
  if (hostname.includes(":")) {
    return isDefault ? `[${hostname}]` : `[${hostname}]:${port}`;
  }
  return isDefault ? hostname : `${hostname}:${port}`;
}

function getHeader(
  headers: http.IncomingHttpHeaders | Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

type PinnedRequestArgs = {
  targetHref: string;
  protocol: "http:" | "https:";
  hostname: string;
  port: number;
  method: string;
  headers: Record<string, string>;
  body?: string | Buffer;
  allowedAddresses: ResolvedAddress[];
  connectTimeoutMs: number;
  headersTimeoutMs: number;
  requestTimeoutMs: number;
  guard: TargetSafetyGuard;
};

async function performPinnedRequest(args: PinnedRequestArgs): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  bodyStream: NodeJS.ReadableStream;
  peerAddress: string;
}> {
  const preferred = args.allowedAddresses.find((a) => a.family === 4) ?? args.allowedAddresses[0];
  if (!preferred) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_DNS_EMPTY,
      "No allowed addresses for connection",
    );
  }

  const isHttps = args.protocol === "https:";
  const lib = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    let peerAddress = preferred.address;
    let settled = false;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    const req = lib.request(
      args.targetHref,
      {
        method: args.method,
        headers: args.headers,
        // Prevent automatic redirects
        // @ts-expect-error not all versions type this
        maxRedirects: 0,
        timeout: args.requestTimeoutMs,
        createConnection: (_options, callback) => {
          const onReady = (err: Error | null, socket?: Socket | TLSSocket) => {
            if (err || !socket) {
              callback?.(err ?? new Error("connection failed"), undefined as unknown as Socket);
              return;
            }
            peerAddress = socket.remoteAddress ?? preferred.address;
            try {
              args.guard.assertPeerAddressAllowed(peerAddress, args.allowedAddresses);
              callback?.(null, socket as Socket);
            } catch (e) {
              socket.destroy();
              callback?.(
                e instanceof Error ? e : new Error("peer mismatch"),
                undefined as unknown as Socket,
              );
            }
          };

          if (isHttps) {
            const socket = tlsConnect({
              host: preferred.address,
              port: args.port,
              servername: args.hostname,
              rejectUnauthorized: true,
              timeout: args.connectTimeoutMs,
              // ALPN
              ALPNProtocols: ["http/1.1"],
            });
            socket.setTimeout(args.connectTimeoutMs, () => {
              socket.destroy(Object.assign(new Error("connect timeout"), { code: "ETIMEDOUT" }));
            });
            socket.once("secureConnect", () => onReady(null, socket));
            socket.once("error", (err) => onReady(err));
            return socket;
          }

          const socket = netConnect({
            host: preferred.address,
            port: args.port,
            timeout: args.connectTimeoutMs,
          });
          socket.setTimeout(args.connectTimeoutMs, () => {
            socket.destroy(Object.assign(new Error("connect timeout"), { code: "ETIMEDOUT" }));
          });
          socket.once("connect", () => onReady(null, socket));
          socket.once("error", (err) => onReady(err));
          return socket;
        },
      },
      (res) => {
        if (settled) return;
        settled = true;
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          bodyStream: res,
          peerAddress,
        });
      },
    );

    req.setTimeout(args.headersTimeoutMs, () => {
      req.destroy(Object.assign(new Error("headers timeout"), { code: "ETIMEDOUT" }));
    });

    req.on("error", fail);

    if (args.body) {
      req.write(args.body);
    }
    req.end();
  });
}

function mapTransportError(error: unknown): TargetSafetyError {
  if (error instanceof TargetSafetyError) return error;
  const message = error instanceof Error ? error.message : "Request failed";
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code: unknown }).code)
      : "";

  if (code === "ETIMEDOUT" || code === "ABORT_ERR" || /timeout/i.test(message)) {
    return new TargetSafetyError(TargetSafetyErrorCode.TARGET_TIMEOUT, "Request timed out");
  }
  if (
    code === "CERT_HAS_EXPIRED" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    /certificate|SSL|TLS/i.test(message)
  ) {
    return new TargetSafetyError(TargetSafetyErrorCode.TARGET_TLS_ERROR, "TLS validation failed");
  }
  return new TargetSafetyError(TargetSafetyErrorCode.TARGET_URL_INVALID, "Outbound request failed");
}

export function createSafeHttpClient(options: SafeHttpClientOptions = {}): SafeHttpClient {
  return new SafeHttpClient(options);
}
