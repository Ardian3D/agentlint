import { Resolver } from "node:dns/promises";
import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import type { DnsLookupFn, DnsLookupOptions, IpFamily } from "./types.js";
import { DEFAULT_DNS_TIMEOUT_MS } from "./constants.js";

export type CreateDnsResolverOptions = {
  timeoutMs?: number;
  /** Optional servers override (tests only). */
  servers?: string[];
};

/**
 * Race a DNS promise against a phase timer and optional hard total-deadline signal.
 * Always cleans up timer and abort listener.
 */
export function raceDnsLookup<T>(
  work: Promise<T>,
  options: {
    timeoutMs: number;
    signal?: AbortSignal;
    hostname: string;
    /** Code when phase timer fires (not abort). */
    phaseTimeoutCode?: TargetSafetyErrorCode;
  },
): Promise<T> {
  const phaseCode = options.phaseTimeoutCode ?? TargetSafetyErrorCode.TARGET_DNS_TIMEOUT;
  const timeoutMs = Math.max(1, options.timeoutMs);

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      options.signal?.removeEventListener("abort", onAbort);
    };

    const finish = (err?: unknown, value?: T) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err !== undefined) {
        reject(err instanceof Error ? err : new Error(String(err)));
      } else {
        resolve(value as T);
      }
    };

    const onAbort = () => {
      finish(
        new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_TIMEOUT,
          "DNS resolution aborted by total request deadline",
          { hostname: options.hostname },
        ),
      );
    };

    if (options.signal?.aborted) {
      onAbort();
      return;
    }

    options.signal?.addEventListener("abort", onAbort, { once: true });

    timer = setTimeout(() => {
      finish(
        new TargetSafetyError(
          phaseCode,
          phaseCode === TargetSafetyErrorCode.TARGET_TIMEOUT
            ? "Total request deadline exceeded during DNS"
            : "DNS resolution timed out",
          { hostname: options.hostname },
        ),
      );
    }, timeoutMs);
    timer.unref?.();

    work.then(
      (value) => finish(undefined, value),
      (err) => finish(err),
    );
  });
}

/**
 * Production DNS resolver: A + AAAA via Node dns promises with timeout + abort.
 * Injectable for tests — never use DoH external providers.
 */
export function createSystemDnsLookup(options: CreateDnsResolverOptions = {}): DnsLookupFn {
  const defaultTimeout = options.timeoutMs ?? DEFAULT_DNS_TIMEOUT_MS;

  return async (hostname, lookupOptions?: DnsLookupOptions) => {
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
      return await raceDnsLookup(lookup(), {
        timeoutMs,
        signal: lookupOptions?.signal,
        hostname,
        phaseTimeoutCode: TargetSafetyErrorCode.TARGET_DNS_TIMEOUT,
      });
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

/** Deterministic mock DNS for unit tests. Honors signal abort when present. */
export function createStaticDnsLookup(
  map: Record<string, Array<{ address: string; family: IpFamily }>>,
): DnsLookupFn {
  return async (hostname, options) => {
    if (options?.signal?.aborted) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_TIMEOUT,
        "DNS resolution aborted by total request deadline",
        { hostname },
      );
    }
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
