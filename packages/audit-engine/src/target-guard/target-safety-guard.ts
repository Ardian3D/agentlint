import { isIP } from "node:net";
import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import { parseTargetUrl } from "./parse-target-url.js";
import { validateHostnamePolicy } from "./validate-target-url.js";
import {
  assertAllAddressesPublic,
  classifyResolvedAddresses,
} from "./validate-resolved-addresses.js";
import { createSystemDnsLookup } from "./dns-resolver.js";
import { classifyIp, isPublicIpClassification } from "./classify-ip.js";
import { defaultTargetSafetyConfig } from "./config.js";
import type {
  DnsLookupFn,
  GuardResult,
  NormalizedTarget,
  ResolvedAddress,
  TargetSafetyConfig,
  TargetValidateOptions,
  TargetValidationResult,
} from "./types.js";
import { raceDnsLookup } from "./dns-resolver.js";

export type TargetSafetyGuardOptions = {
  config?: Partial<TargetSafetyConfig> | TargetSafetyConfig;
  dnsLookup?: DnsLookupFn;
};

/**
 * Target Safety Guard — sole gate for outbound target validation.
 * No network request is performed by this class; DNS is the only network touchpoint.
 */
export class TargetSafetyGuard {
  private readonly config: TargetSafetyConfig;
  private readonly dnsLookup: DnsLookupFn;

  constructor(options: TargetSafetyGuardOptions = {}) {
    const base = defaultTargetSafetyConfig();
    this.config = { ...base, ...options.config };
    this.dnsLookup =
      options.dnsLookup ??
      createSystemDnsLookup({
        timeoutMs: this.config.dnsTimeoutMs,
      });
  }

  getConfig(): TargetSafetyConfig {
    return { ...this.config, allowedPorts: [...this.config.allowedPorts] };
  }

  /**
   * Full validation: parse → hostname policy → DNS → all addresses public.
   * DNS is bounded by options.timeoutMs and cancelled by options.signal (hard total deadline).
   */
  async validate(
    url: string,
    options: TargetValidateOptions = {},
  ): Promise<TargetValidationResult> {
    const target = this.parseAndPolicyCheck(url);
    const resolvedAddresses = await this.resolveAndValidate(target, options);
    return {
      target,
      resolvedAddresses,
      allowedAddresses: resolvedAddresses,
    };
  }

  /** Non-throwing wrapper. */
  async check(url: string): Promise<GuardResult> {
    try {
      const validation = await this.validate(url);
      return { ok: true, validation };
    } catch (error) {
      if (error instanceof TargetSafetyError) {
        return {
          ok: false,
          code: error.code,
          message: error.message,
          hostname:
            typeof error.details?.hostname === "string" ? error.details.hostname : undefined,
        };
      }
      return {
        ok: false,
        code: TargetSafetyErrorCode.TARGET_URL_INVALID,
        message: "Target validation failed",
      };
    }
  }

  parseAndPolicyCheck(url: string): NormalizedTarget {
    const target = parseTargetUrl(url, {
      allowedPorts: this.config.allowedPorts,
      allowIpLiterals: this.config.allowIpLiterals,
    });
    validateHostnamePolicy(target);

    if (target.isIpLiteral) {
      const host = target.hostnameAscii.replace(/^\[|\]$/g, "");
      const { classification } = classifyIp(host);
      if (!isPublicIpClassification(classification)) {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
          "IP literal is not a public address",
          { classification },
        );
      }
    }

    return target;
  }

  async resolveAndValidate(
    target: NormalizedTarget,
    options: TargetValidateOptions = {},
  ): Promise<ResolvedAddress[]> {
    if (target.isIpLiteral) {
      const host = target.hostnameAscii.replace(/^\[|\]$/g, "");
      const family = isIP(host) as 4 | 6;
      const classified = classifyResolvedAddresses([{ address: host, family }]);
      return assertAllAddressesPublic(classified);
    }

    if (options.signal?.aborted) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_TIMEOUT,
        "DNS resolution aborted by total request deadline",
        { hostname: target.hostnameAscii },
      );
    }

    const timeoutMs = options.timeoutMs ?? this.config.dnsTimeoutMs;
    const phaseTimeoutCode = options.phaseTimeoutCode ?? TargetSafetyErrorCode.TARGET_DNS_TIMEOUT;

    let records: Array<{ address: string; family: 4 | 6 }>;
    try {
      // Outer race enforces budget even if the injected lookup ignores signal/timeout.
      records = await raceDnsLookup(
        this.dnsLookup(target.hostnameAscii, {
          timeoutMs,
          signal: options.signal,
        }),
        {
          timeoutMs,
          signal: options.signal,
          hostname: target.hostnameAscii,
          phaseTimeoutCode,
        },
      );
    } catch (error) {
      if (error instanceof TargetSafetyError) throw error;
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_DNS_RESOLUTION_FAILED,
        "DNS resolution failed",
        { hostname: target.hostnameAscii },
      );
    }

    if (!records.length) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_DNS_EMPTY,
        "DNS resolution returned no addresses",
        { hostname: target.hostnameAscii },
      );
    }

    const classified = classifyResolvedAddresses(records);
    return assertAllAddressesPublic(classified);
  }

  /**
   * Re-validate an already-normalized target (e.g. after redirect parse).
   * Always re-resolves DNS — never trust prior resolution alone.
   */
  async revalidateTarget(
    target: NormalizedTarget,
    options: TargetValidateOptions = {},
  ): Promise<TargetValidationResult> {
    validateHostnamePolicy(target);
    if (!this.config.allowedPorts.includes(target.port)) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_PORT_NOT_ALLOWED,
        `Port ${target.port} is not allowed`,
      );
    }
    const resolvedAddresses = await this.resolveAndValidate(target, options);
    return { target, resolvedAddresses, allowedAddresses: resolvedAddresses };
  }

  /**
   * Ensure a connected peer address is among the validated public set.
   */
  assertPeerAddressAllowed(peerAddress: string, allowed: ResolvedAddress[]): void {
    const normalizedPeer = peerAddress.replace(/^::ffff:/, "");
    const ok = allowed.some((a) => {
      if (a.address === peerAddress || a.address === normalizedPeer) return true;
      // IPv4-mapped form
      if (peerAddress === `::ffff:${a.address}`) return true;
      return false;
    });
    if (!ok) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH,
        "Connected peer address is not in the validated public address set",
        {
          peerFamily: classifyIp(normalizedPeer).family,
          allowedCount: allowed.length,
        },
      );
    }
    const { classification } = classifyIp(normalizedPeer);
    if (!isPublicIpClassification(classification)) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_DNS_REBINDING_DETECTED,
        "Connected peer address is not public",
        { classification },
      );
    }
  }
}

export function createTargetSafetyGuard(options: TargetSafetyGuardOptions = {}): TargetSafetyGuard {
  return new TargetSafetyGuard(options);
}
