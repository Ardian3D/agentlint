/**
 * TEST-ONLY factory for SafeHttpClient with injectable transport / peer verify.
 *
 * - Not included in the production TypeScript build (see tsconfig exclude).
 * - Not re-exported from package root or package.json exports.
 * - Do not import from application code.
 */
import {
  SafeHttpClientImpl,
  type SafeHttpClient,
  type SafeHttpClientImplOptions,
  type TransportFn,
} from "../safe-http-client-impl.js";

export type { TransportFn };
export type SafeHttpClientForTestsOptions = SafeHttpClientImplOptions;

export function createSafeHttpClientForTests(
  options: SafeHttpClientForTestsOptions = {},
): SafeHttpClient {
  return new SafeHttpClientImpl(options);
}
