/**
 * Safe provider response-shape diagnostics for operator verification.
 * Never includes raw bodies, prompts, API keys, or full model text.
 */

export type SafeProviderShapeDiagnostics = {
  stage: string;
  httpStatus: number | null;
  contentType: string | null;
  responseByteLength: number | null;
  envelopeJsonOk: boolean | null;
  topLevelKeys: string[] | null;
  choicesType: string | null;
  choicesCount: number | null;
  hasMessage: boolean | null;
  contentValueType: string | null;
  contentCharLength: number | null;
  contentStartsWithFence: boolean | null;
  appearsTruncated: boolean | null;
  finishReason: string | null;
  /** First 12 chars of x-request-id / request-id only. */
  requestIdPrefix: string | null;
};

export function emptyDiagnostics(
  partial: Partial<SafeProviderShapeDiagnostics> = {},
): SafeProviderShapeDiagnostics {
  return {
    stage: partial.stage ?? "unknown",
    httpStatus: partial.httpStatus ?? null,
    contentType: partial.contentType ?? null,
    responseByteLength: partial.responseByteLength ?? null,
    envelopeJsonOk: partial.envelopeJsonOk ?? null,
    topLevelKeys: partial.topLevelKeys ?? null,
    choicesType: partial.choicesType ?? null,
    choicesCount: partial.choicesCount ?? null,
    hasMessage: partial.hasMessage ?? null,
    contentValueType: partial.contentValueType ?? null,
    contentCharLength: partial.contentCharLength ?? null,
    contentStartsWithFence: partial.contentStartsWithFence ?? null,
    appearsTruncated: partial.appearsTruncated ?? null,
    finishReason: partial.finishReason ?? null,
    requestIdPrefix: partial.requestIdPrefix ?? null,
  };
}

export function safeRequestIdPrefix(headers: Headers | null | undefined): string | null {
  if (!headers) return null;
  const raw =
    headers.get("x-request-id") ??
    headers.get("request-id") ??
    headers.get("x-ds-request-id") ??
    null;
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^A-Za-z0-9\-_.]/g, "");
  if (!cleaned) return null;
  return cleaned.slice(0, 12);
}

export function safeContentType(headers: Headers | null | undefined): string | null {
  if (!headers) return null;
  const ct = headers.get("content-type");
  if (!ct) return null;
  // Keep type/subtype only — strip parameters that might be unusual.
  return ct.split(";")[0]?.trim().slice(0, 80) ?? null;
}

export function describeValueType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

export function sortedObjectKeys(value: unknown): string[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.keys(value as Record<string, unknown>)
    .sort()
    .slice(0, 40);
}

export function contentStartsWithFence(text: string): boolean {
  return /^```/.test(text.trim());
}
