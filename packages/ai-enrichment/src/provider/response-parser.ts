import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "./errors.js";

/**
 * Extract JSON object text from a provider completion.
 * Rejects empty / oversized content before schema validation.
 */
export function extractJsonObjectText(content: string, maxBytes: number): string {
  const trimmed = content.trim();
  if (!trimmed) {
    throw new AiProviderError(AiErrorCode.AI_EMPTY_OUTPUT, "Provider returned empty content", {
      retryable: false,
    });
  }
  if (Buffer.byteLength(trimmed, "utf8") > maxBytes) {
    throw new AiProviderError(
      AiErrorCode.AI_OVERSIZED_OUTPUT,
      "Provider output exceeds byte limit",
      {
        retryable: false,
      },
    );
  }

  // Prefer fenced ```json blocks, else first {...} span.
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence?.[1]?.trim() ?? trimmed;

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new AiProviderError(
      AiErrorCode.AI_MALFORMED_JSON,
      "Provider content is not a JSON object",
      {
        retryable: false,
      },
    );
  }
  return candidate.slice(start, end + 1);
}

export function parseProviderJson(content: string, maxBytes: number): unknown {
  const jsonText = extractJsonObjectText(content, maxBytes);
  try {
    return JSON.parse(jsonText) as unknown;
  } catch {
    throw new AiProviderError(AiErrorCode.AI_MALFORMED_JSON, "Provider returned invalid JSON", {
      retryable: false,
    });
  }
}
