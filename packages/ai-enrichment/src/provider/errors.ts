import { AiErrorCode } from "../contracts/error-codes.js";
import type { SafeProviderShapeDiagnostics } from "./safe-diagnostics.js";
import type { ProviderRequestTiming } from "./timing.js";

export class AiProviderError extends Error {
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  readonly httpStatus: number | null;
  /** Safe shape diagnostics only — never raw bodies/prompts/keys. */
  readonly diagnostics: SafeProviderShapeDiagnostics | null;
  /** Safe timing stages when available. */
  readonly timing: ProviderRequestTiming | null;

  constructor(
    code: AiErrorCode,
    message: string,
    options: {
      retryable?: boolean;
      httpStatus?: number | null;
      diagnostics?: SafeProviderShapeDiagnostics | null;
      timing?: ProviderRequestTiming | null;
    } = {},
  ) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.httpStatus = options.httpStatus ?? null;
    this.diagnostics = options.diagnostics ?? null;
    this.timing = options.timing ?? null;
  }
}

/** Strip secrets / long tokens from error messages before logging or wrapping. */
export function sanitizeProviderErrorMessage(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [redacted]")
    .replace(/sk-[A-Za-z0-9]{8,}/gi, "[redacted-key]")
    .replace(/api[_-]?key["']?\s*[:=]\s*["']?[^"'&\s]+/gi, "api_key=[redacted]")
    .replace(/[A-Za-z0-9+/=]{40,}/g, "[redacted-long-token]")
    .slice(0, 300);
}

export function mapHttpStatusToProviderError(status: number, bodySnippet: string): AiProviderError {
  const safe = sanitizeProviderErrorMessage(bodySnippet);
  if (status === 401 || status === 403) {
    return new AiProviderError(AiErrorCode.AI_PROVIDER_AUTH, "Provider authentication failed", {
      retryable: false,
      httpStatus: status,
    });
  }
  if (status === 429) {
    return new AiProviderError(AiErrorCode.AI_RATE_LIMITED, "Provider rate limited", {
      retryable: true,
      httpStatus: status,
    });
  }
  // Model / request validation often returns 400 with a structured error.
  if (status === 400) {
    return new AiProviderError(
      AiErrorCode.AI_CONFIG_INVALID,
      `Provider rejected request (${status}): ${safe}`,
      { retryable: false, httpStatus: status },
    );
  }
  if (status === 404) {
    return new AiProviderError(
      AiErrorCode.AI_CONFIG_INVALID,
      `Provider resource not found (${status}) — check model/base URL`,
      { retryable: false, httpStatus: status },
    );
  }
  if (status >= 500 && status <= 599) {
    return new AiProviderError(
      AiErrorCode.AI_PROVIDER_UNAVAILABLE,
      `Provider unavailable (${status})`,
      { retryable: true, httpStatus: status },
    );
  }
  return new AiProviderError(
    AiErrorCode.AI_PROVIDER_UNAVAILABLE,
    `Provider request failed (${status}): ${safe}`,
    { retryable: false, httpStatus: status },
  );
}
