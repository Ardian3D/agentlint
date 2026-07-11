/** Default allowed ports for MVP (PRD §24.1). */
export const DEFAULT_ALLOWED_PORTS = Object.freeze([80, 443] as const);

/** PRD: maximum redirects = 3. */
export const DEFAULT_MAX_REDIRECTS = 3;

/** PRD: maximum response 1 MB. */
export const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576;

/** PRD: max submitted body 16 KB. */
export const DEFAULT_MAX_REQUEST_BODY_BYTES = 16_384;

export const DEFAULT_DNS_TIMEOUT_MS = 3_000;
export const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;
export const DEFAULT_HEADERS_TIMEOUT_MS = 10_000;
export const DEFAULT_BODY_TIMEOUT_MS = 15_000;
export const DEFAULT_TOTAL_TIMEOUT_MS = 15_000;
/** Per outbound request budget (PRD §24.3). */
export const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;

export const ALLOWED_SCHEMES = Object.freeze(["http:", "https:"] as const);

export const ALLOWED_METHODS = Object.freeze(["GET", "POST"] as const);

export const AGENTLINT_USER_AGENT = "AgentLint/1.0 (+https://agentlint.dev; readiness-audit)";

/** Hostnames always blocked (case-insensitive exact match after lowercasing). */
export const BLOCKED_HOSTNAMES = Object.freeze([
  "localhost",
  "metadata.google.internal",
  "metadata",
  "metadata.azure.com",
  "instance-data",
]);

/** Blocked hostname suffixes (match host or any parent label). */
export const BLOCKED_HOSTNAME_SUFFIXES = Object.freeze([".local", ".internal", ".localhost"]);

/** Known cloud metadata IPv4. */
export const METADATA_IPV4 = Object.freeze(["169.254.169.254", "169.254.170.2"] as const);

/** Hard ceiling for configurable limits (production cannot set unbounded values). */
export const LIMIT_CEILINGS = Object.freeze({
  dnsTimeoutMs: 10_000,
  connectTimeoutMs: 15_000,
  headersTimeoutMs: 30_000,
  bodyTimeoutMs: 30_000,
  totalTimeoutMs: 30_000,
  requestTimeoutMs: 15_000,
  maxResponseBytes: 5_242_880, // 5 MB absolute ceiling
  maxRedirects: 5,
  maxRequestBodyBytes: 65_536,
});
