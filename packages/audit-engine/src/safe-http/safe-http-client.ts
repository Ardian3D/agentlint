/**
 * Public safe-http surface.
 *
 * Production callers get createSafeHttpClient only — no transport injection,
 * no createForTests, no class with injectable constructor on the package root.
 */
import {
  SafeHttpClientImpl,
  type SafeHttpClient,
  type SafeHttpClientPublicOptions,
} from "./safe-http-client-impl.js";

export type SafeHttpClientOptions = SafeHttpClientPublicOptions;
export type { SafeHttpClient };

/**
 * Production factory — always uses pinned production transport.
 * Extra runtime keys such as transportRequest / verifyPeer are ignored.
 */
export function createSafeHttpClient(options: SafeHttpClientOptions = {}): SafeHttpClient {
  // Explicit allowlist only (defense in depth beyond TypeScript).
  return new SafeHttpClientImpl({
    config: options.config,
    dnsLookup: options.dnsLookup,
  });
}
