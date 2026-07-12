import type { TargetSafetyErrorCode } from "./errors.js";

export type HttpScheme = "http:" | "https:";
export type HttpMethod = "GET" | "POST";

export type IpFamily = 4 | 6;

export type IpClassification =
  | "public"
  | "loopback"
  | "private"
  | "link_local"
  | "shared_cgnat"
  | "multicast"
  | "broadcast"
  | "unspecified"
  | "documentation"
  | "reserved"
  | "unique_local"
  | "metadata"
  | "invalid";

export type NormalizedTarget = {
  /** Original input string (not for logging if sensitive). */
  input: string;
  href: string;
  origin: string;
  protocol: HttpScheme;
  hostname: string;
  /** ASCII/punycode hostname used for DNS and TLS SNI. */
  hostnameAscii: string;
  port: number;
  pathname: string;
  search: string;
  /** Credential-free href without fragment. */
  normalizedHref: string;
  /** True when hostname is a literal IP. */
  isIpLiteral: boolean;
};

export type ResolvedAddress = {
  address: string;
  family: IpFamily;
  classification: IpClassification;
};

export type TargetValidationResult = {
  target: NormalizedTarget;
  resolvedAddresses: ResolvedAddress[];
  /** Addresses that may be used for outbound connect (all public). */
  allowedAddresses: ResolvedAddress[];
};

export type GuardBlockResult = {
  ok: false;
  code: TargetSafetyErrorCode;
  message: string;
  hostname?: string;
};

export type GuardAllowResult = {
  ok: true;
  validation: TargetValidationResult;
};

export type GuardResult = GuardAllowResult | GuardBlockResult;

export type TargetSafetyConfig = {
  allowedPorts: readonly number[];
  allowIpLiterals: boolean;
  dnsTimeoutMs: number;
  maxRedirects: number;
  maxResponseBytes: number;
  maxRequestBodyBytes: number;
  connectTimeoutMs: number;
  headersTimeoutMs: number;
  bodyTimeoutMs: number;
  totalTimeoutMs: number;
  requestTimeoutMs: number;
  userAgent: string;
};

export type DnsLookupOptions = {
  /** Effective DNS phase timeout (already min'd with remaining total deadline). */
  timeoutMs?: number;
  /** Abort signal for hard total deadline cancellation. */
  signal?: AbortSignal;
};

export type DnsLookupFn = (
  hostname: string,
  options?: DnsLookupOptions,
) => Promise<Array<{ address: string; family: IpFamily }>>;

/** Options for TargetSafetyGuard.validate with hard deadline support. */
export type TargetValidateOptions = {
  /** Effective DNS timeout: min(configuredDnsTimeoutMs, remainingTotalMs). */
  timeoutMs?: number;
  /** Hard total-deadline abort signal. */
  signal?: AbortSignal;
  /**
   * Error code when the DNS phase timer fires (not abort signal).
   * Use TARGET_TIMEOUT when budget was capped by remaining total deadline.
   * Use TARGET_DNS_TIMEOUT when configured DNS timeout is the limiter.
   */
  phaseTimeoutCode?: TargetSafetyErrorCode;
};

export type RedirectHopMeta = {
  from: string;
  to: string;
  statusCode: number;
};
