import type { TargetSafetyGuardOptions } from "../target-guard/target-safety-guard.js";
import { TargetSafetyGuard } from "../target-guard/target-safety-guard.js";
import { ALLOWED_METHODS } from "../target-guard/constants.js";
import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import {
  assertRedirectBudget,
  resolveRedirectLocation,
  sanitizeRedirectTargetMeta,
  sanitizeRedirectUrlForMeta,
} from "../target-guard/redirect-policy.js";
import { parseTargetUrl } from "../target-guard/parse-target-url.js";
import type { HttpMethod, RedirectHopMeta } from "../target-guard/types.js";
import { readBoundedBody } from "./bounded-response-reader.js";
import { RequestDeadline } from "./deadline.js";
import { destroyResponseStream } from "./destroy-stream.js";
import { buildOutboundRequestHeaders } from "./request-headers.js";
import {
  assertIdentityContentEncoding,
  filterSafeResponseHeaders,
  getHeader,
} from "./response-headers.js";
import {
  performPinnedRequest,
  productionPeerVerify,
  type PeerVerifyFn,
  type PinnedTransportArgs,
  type PinnedTransportResult,
} from "./pinned-transport.js";
import type { SafeHttpRequest, SafeHttpResponse } from "./types.js";

/** Public options — no transport injection. */
export type SafeHttpClientOptions = TargetSafetyGuardOptions;

type TransportFn = (args: PinnedTransportArgs) => Promise<PinnedTransportResult>;

type InternalClientOptions = SafeHttpClientOptions & {
  /** @internal Test-only transport. Never expose on public factory. */
  transportRequest?: TransportFn;
  /** @internal Test-only peer verify (e.g. loopback harness). */
  verifyPeer?: PeerVerifyFn;
};

/**
 * Safe HTTP client foundation for Phase 4+.
 *
 * Public construction always uses the production pinned transport.
 * Transport injection is available only via {@link createSafeHttpClientForTests}
 * which is **not** re-exported from the package root.
 */
export class SafeHttpClient {
  private readonly guard: TargetSafetyGuard;
  private readonly transportRequest: TransportFn;
  private readonly verifyPeer: PeerVerifyFn;

  private constructor(options: InternalClientOptions = {}) {
    this.guard = new TargetSafetyGuard(options);
    this.transportRequest = options.transportRequest ?? performPinnedRequest;
    this.verifyPeer = options.verifyPeer ?? productionPeerVerify(this.guard);
  }

  /**
   * Production constructor — never accepts transport/peer injection even if
   * extra keys are present at runtime (defense in depth beyond TypeScript).
   */
  static create(options: SafeHttpClientOptions = {}): SafeHttpClient {
    // Explicit allowlist of public options only (strip transportRequest / verifyPeer).
    return new SafeHttpClient({
      config: options.config,
      dnsLookup: options.dnsLookup,
    });
  }

  /**
   * @internal Test-only factory. Not part of public package API.
   */
  static createForTests(options: InternalClientOptions): SafeHttpClient {
    return new SafeHttpClient(options);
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
    let lastDnsMs: number | null = null;
    let hop = 0;

    // Hard wall-clock total deadline — never reset on redirect
    const deadline = new RequestDeadline(config.totalTimeoutMs);
    const abortController = new AbortController();
    const absoluteTimer = setTimeout(() => {
      abortController.abort();
    }, config.totalTimeoutMs);
    absoluteTimer.unref?.();

    try {
      while (true) {
        deadline.assertNotExpired(Date.now(), "loop");

        const dnsStarted = Date.now();
        const dnsBudget = deadline.phaseTimeoutMs(config.dnsTimeoutMs, Date.now(), "dns");
        // ALWAYS validate before any request (including redirects)
        const validation = await this.guard.validate(currentUrl);
        // Note: system DNS uses its own timeout; we still enforce wall clock after
        lastDnsMs = Date.now() - dnsStarted;
        if (Date.now() - dnsStarted > dnsBudget + 50) {
          // Soft check; hard deadline still enforced below
        }
        deadline.assertNotExpired(Date.now(), "after-dns");

        const { target, allowedAddresses } = validation;
        seen.add(target.normalizedHref);

        const hostHeader = defaultPortHost(target.hostnameAscii, target.port, target.protocol);
        const { headers } = buildOutboundRequestHeaders({
          callerHeaders: hop === 0 ? input.headers : undefined,
          host: hostHeader,
          userAgent: config.userAgent,
        });

        const connectMs = deadline.phaseTimeoutMs(config.connectTimeoutMs, Date.now(), "connect");
        const headersMs = deadline.phaseTimeoutMs(config.headersTimeoutMs, Date.now(), "headers");
        const requestMs = deadline.phaseTimeoutMs(config.requestTimeoutMs, Date.now(), "request");

        let transportResult: PinnedTransportResult;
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
            connectTimeoutMs: connectMs,
            headersTimeoutMs: headersMs,
            requestTimeoutMs: requestMs,
            verifyPeer: this.verifyPeer,
            signal: abortController.signal,
          });
        } catch (error) {
          throw mapTransportError(error);
        }

        const { statusCode, headers: resHeaders, bodyStream, peerAddress, abort } = transportResult;

        // Production path also verifies inside transport; re-assert for safety
        this.verifyPeer(peerAddress, allowedAddresses);

        const location = getHeader(
          resHeaders as Record<string, string | string[] | undefined>,
          "location",
        );
        const isRedirect = statusCode >= 300 && statusCode < 400 && Boolean(location);

        if (isRedirect && location && followRedirects) {
          // POST must never auto-follow redirects (no silent method change / body replay)
          if (method === "POST") {
            destroyResponseStream(bodyStream);
            abort();
            throw new TargetSafetyError(
              TargetSafetyErrorCode.TARGET_POST_REDIRECT_NOT_ALLOWED,
              "POST redirects are not followed automatically",
              { statusCode },
            );
          }

          const nextUrl = resolveRedirectLocation(target.normalizedHref, location);
          assertRedirectBudget(hop, maxRedirects, seen, nextUrl);

          const toMeta = sanitizeRedirectTargetMeta(
            nextUrl,
            {
              allowedPorts: config.allowedPorts,
              allowIpLiterals: config.allowIpLiterals,
            },
            parseTargetUrl,
          );

          redirectChain.push({
            from: sanitizeRedirectUrlForMeta(target),
            to: toMeta,
            statusCode,
          });

          // FIX: do not wait for redirect body — destroy immediately
          destroyResponseStream(bodyStream);
          abort();

          currentUrl = nextUrl;
          hop += 1;
          deadline.assertNotExpired(Date.now(), "redirect-hop");
          continue;
        }

        // Compression policy A
        assertIdentityContentEncoding(resHeaders as Record<string, string | string[] | undefined>);

        const bodyMs = deadline.phaseTimeoutMs(config.bodyTimeoutMs, Date.now(), "body");
        const { body, byteLength } = await readBoundedBody(bodyStream, config.maxResponseBytes, {
          bodyTimeoutMs: bodyMs,
          signal: abortController.signal,
        });

        const safeHeaders = filterSafeResponseHeaders(
          resHeaders as Record<string, string | string[] | undefined>,
        );

        return {
          statusCode,
          headers: safeHeaders,
          body,
          bodyByteLength: byteLength,
          truncated: false,
          finalUrl: target.normalizedHref,
          redirectChain,
          timings: { dnsMs: lastDnsMs, totalMs: deadline.elapsedMs() },
          validated: validation,
          peerAddress,
          contentType: getHeader(safeHeaders, "content-type"),
        };
      }
    } finally {
      clearTimeout(absoluteTimer);
      if (!abortController.signal.aborted) {
        abortController.abort();
      }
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

function mapTransportError(error: unknown): TargetSafetyError {
  if (error instanceof TargetSafetyError) return error;
  const message = error instanceof Error ? error.message : "Request failed";
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code: unknown }).code)
      : "";

  if (
    code === "ETIMEDOUT" ||
    code === "ABORT_ERR" ||
    code === "ERR_CANCELED" ||
    /timeout|aborted/i.test(message)
  ) {
    return new TargetSafetyError(TargetSafetyErrorCode.TARGET_TIMEOUT, "Request timed out");
  }
  if (
    code === "CERT_HAS_EXPIRED" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    /certificate|SSL|TLS/i.test(message)
  ) {
    return new TargetSafetyError(TargetSafetyErrorCode.TARGET_TLS_ERROR, "TLS validation failed");
  }
  return new TargetSafetyError(TargetSafetyErrorCode.TARGET_URL_INVALID, "Outbound request failed");
}

/** Public factory — production transport only. */
export function createSafeHttpClient(options: SafeHttpClientOptions = {}): SafeHttpClient {
  return SafeHttpClient.create(options);
}

/**
 * @internal Test-only. Do not import from application code.
 * Not re-exported from package root `index.ts`.
 */
export function createSafeHttpClientForTests(options: InternalClientOptions): SafeHttpClient {
  return SafeHttpClient.createForTests(options);
}
