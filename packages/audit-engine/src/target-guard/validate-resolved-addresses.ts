import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import { classifyIp, isPublicIpClassification } from "./classify-ip.js";
import type { ResolvedAddress } from "./types.js";

export function classifyResolvedAddresses(
  records: Array<{ address: string; family: 4 | 6 }>,
): ResolvedAddress[] {
  return records.map((r) => {
    const { family, classification } = classifyIp(r.address);
    return {
      address: r.address,
      family: family ?? r.family,
      classification,
    };
  });
}

/**
 * All resolved addresses must be public. Mixed public/private is rejected.
 */
export function assertAllAddressesPublic(addresses: ResolvedAddress[]): ResolvedAddress[] {
  if (addresses.length === 0) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_DNS_EMPTY,
      "DNS resolution returned no addresses",
    );
  }

  const blocked = addresses.filter((a) => !isPublicIpClassification(a.classification));
  if (blocked.length > 0) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
      "One or more resolved addresses are not public",
      {
        blocked: blocked.map((b) => ({
          // Do not over-share; classification is enough for ops
          family: b.family,
          classification: b.classification,
        })),
        totalResolved: addresses.length,
      },
    );
  }

  return addresses;
}
