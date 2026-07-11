import { Resolver } from "node:dns/promises";
import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import type { DnsLookupFn, IpFamily } from "./types.js";
import { DEFAULT_DNS_TIMEOUT_MS } from "./constants.js";

export type CreateDnsResolverOptions = {
  timeoutMs?: number;
  /** Optional servers override (tests only). */
  servers?: string[];
};

/**
 * Production DNS resolver: A + AAAA via Node dns promises with timeout.
 * Injectable for tests — never use DoH external providers.
 */
export function createSystemDnsLookup(options: CreateDnsResolverOptions = {}): DnsLookupFn {
  const defaultTimeout = options.timeoutMs ?? DEFAULT_DNS_TIMEOUT_MS;

  return async (hostname, lookupOptions) => {
    const timeoutMs = lookupOptions?.timeoutMs ?? defaultTimeout;
    const resolver = new Resolver();
    if (options.servers?.length) {
      resolver.setServers(options.servers);
    }

    const lookup = async (): Promise<Array<{ address: string; family: IpFamily }>> => {
      const results: Array<{ address: string; family: IpFamily }> = [];
      const tasks: Promise<void>[] = [
        resolver
          .resolve4(hostname)
          .then((addrs) => {
            for (const address of addrs) {
              results.push({ address, family: 4 });
            }
          })
          .catch((err: NodeJS.ErrnoException) => {
            if (err.code !== "ENODATA" && err.code !== "ENOTFOUND") {
              throw err;
            }
          }),
        resolver
          .resolve6(hostname)
          .then((addrs) => {
            for (const address of addrs) {
              results.push({ address, family: 6 });
            }
          })
          .catch((err: NodeJS.ErrnoException) => {
            if (err.code !== "ENODATA" && err.code !== "ENOTFOUND") {
              throw err;
            }
          }),
      ];
      await Promise.all(tasks);
      return results;
    };

    try {
      return await withTimeout(lookup(), timeoutMs, hostname);
    } catch (error) {
      if (error instanceof TargetSafetyError) throw error;
      const code =
        typeof error === "object" && error && "code" in error
          ? String((error as { code: unknown }).code)
          : "";
      if (code === "ETIMEOUT" || code === "TIMEOUT") {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_DNS_TIMEOUT,
          "DNS resolution timed out",
          { hostname },
        );
      }
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_DNS_RESOLUTION_FAILED,
        "DNS resolution failed",
        { hostname },
      );
    }
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, hostname: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_DNS_TIMEOUT,
          "DNS resolution timed out",
          { hostname },
        ),
      );
    }, ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Deterministic mock DNS for unit tests. */
export function createStaticDnsLookup(
  map: Record<string, Array<{ address: string; family: IpFamily }>>,
): DnsLookupFn {
  return async (hostname) => {
    const key = hostname.toLowerCase().replace(/\.$/, "");
    if (!(key in map)) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_DNS_RESOLUTION_FAILED,
        "DNS resolution failed",
        { hostname: key },
      );
    }
    return map[key]!.map((r) => ({ ...r }));
  };
}
