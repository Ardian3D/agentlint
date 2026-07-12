export { TargetSafetyError, TargetSafetyErrorCode, isTargetSafetyError } from "./errors.js";
export {
  DEFAULT_ALLOWED_PORTS,
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_MAX_RESPONSE_BYTES,
  AGENTLINT_USER_AGENT,
} from "./constants.js";
export type {
  NormalizedTarget,
  ResolvedAddress,
  TargetValidationResult,
  TargetSafetyConfig,
  DnsLookupFn,
  DnsLookupOptions,
  TargetValidateOptions,
  GuardResult,
  HttpMethod,
  IpClassification,
  RedirectHopMeta,
} from "./types.js";
export { parseTargetUrl } from "./parse-target-url.js";
export { normalizeTargetUrl } from "./normalize-target-url.js";
export { validateHostnamePolicy } from "./validate-target-url.js";
export {
  classifyIp,
  isPublicIpClassification,
  tryCoerceHostToIp,
  expandIpv6,
} from "./classify-ip.js";
export {
  classifyResolvedAddresses,
  assertAllAddressesPublic,
} from "./validate-resolved-addresses.js";
export { createSystemDnsLookup, createStaticDnsLookup, raceDnsLookup } from "./dns-resolver.js";
export {
  resolveRedirectLocation,
  assertRedirectBudget,
  sanitizeRedirectUrlForMeta,
  sanitizeRedirectTargetMeta,
} from "./redirect-policy.js";
export {
  TargetSafetyGuard,
  createTargetSafetyGuard,
  type TargetSafetyGuardOptions,
} from "./target-safety-guard.js";
export { loadTargetSafetyConfig, defaultTargetSafetyConfig } from "./config.js";
