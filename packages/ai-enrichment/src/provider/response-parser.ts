import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "./errors.js";
import {
  contentStartsWithFence,
  describeValueType,
  emptyDiagnostics,
  type SafeProviderShapeDiagnostics,
} from "./safe-diagnostics.js";

/**
 * Extract a single JSON object text from provider message content.
 * Strict but practical:
 * - plain JSON object string
 * - single outer Markdown ```json fence
 * - leading/trailing whitespace
 * Rejects prose-only, multiple competing objects, and incomplete braces.
 */
export function extractJsonObjectText(
  content: string,
  maxBytes: number,
  baseDiag?: Partial<SafeProviderShapeDiagnostics>,
): string {
  const trimmed = content.trim();
  const diagBase = {
    contentValueType: "string",
    contentCharLength: trimmed.length,
    contentStartsWithFence: contentStartsWithFence(trimmed),
    ...baseDiag,
  };

  if (!trimmed) {
    throw new AiProviderError(AiErrorCode.AI_CONTENT_MISSING, "Provider returned empty content", {
      retryable: false,
      diagnostics: emptyDiagnostics({ ...diagBase, stage: "content_empty" }),
    });
  }
  if (Buffer.byteLength(trimmed, "utf8") > maxBytes) {
    throw new AiProviderError(
      AiErrorCode.AI_OVERSIZED_OUTPUT,
      "Provider output exceeds byte limit",
      {
        retryable: false,
        diagnostics: emptyDiagnostics({ ...diagBase, stage: "content_oversized" }),
      },
    );
  }

  const candidate = stripSingleMarkdownJsonFence(trimmed);
  const balanced = extractSingleBalancedObject(candidate);
  if (!balanced.ok) {
    if (balanced.reason === "truncated") {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_TRUNCATED,
        "Provider content appears truncated",
        {
          retryable: true,
          diagnostics: emptyDiagnostics({
            ...diagBase,
            stage: "content_truncated",
            appearsTruncated: true,
          }),
        },
      );
    }
    if (balanced.reason === "multiple") {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_JSON_INVALID,
        "Provider content contains multiple JSON objects",
        {
          retryable: false,
          diagnostics: emptyDiagnostics({ ...diagBase, stage: "content_multiple_objects" }),
        },
      );
    }
    if (balanced.reason === "prose") {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_JSON_INVALID,
        "Provider content is not a JSON object",
        {
          retryable: false,
          diagnostics: emptyDiagnostics({ ...diagBase, stage: "content_prose_only" }),
        },
      );
    }
    throw new AiProviderError(
      AiErrorCode.AI_CONTENT_JSON_INVALID,
      "Provider content is not a JSON object",
      {
        retryable: false,
        diagnostics: emptyDiagnostics({ ...diagBase, stage: "content_not_object" }),
      },
    );
  }

  return balanced.text;
}

/**
 * Parse provider completion content into a single JSON value (object expected later).
 * Accepts string content only at this layer; objects are handled by callers.
 */
export function parseProviderJson(
  content: string,
  maxBytes: number,
  baseDiag?: Partial<SafeProviderShapeDiagnostics>,
): unknown {
  const jsonText = extractJsonObjectText(content, maxBytes, baseDiag);
  try {
    return JSON.parse(jsonText) as unknown;
  } catch {
    // Incomplete JSON often surfaces as SyntaxError after brace extraction edge cases.
    if (looksTruncatedJson(jsonText)) {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_TRUNCATED,
        "Provider content JSON appears truncated",
        {
          retryable: true,
          diagnostics: emptyDiagnostics({
            stage: "content_json_parse_truncated",
            contentValueType: "string",
            contentCharLength: jsonText.length,
            contentStartsWithFence: contentStartsWithFence(content),
            appearsTruncated: true,
            ...baseDiag,
          }),
        },
      );
    }
    throw new AiProviderError(
      AiErrorCode.AI_CONTENT_JSON_INVALID,
      "Provider content is invalid JSON",
      {
        retryable: false,
        diagnostics: emptyDiagnostics({
          stage: "content_json_parse",
          contentValueType: "string",
          contentCharLength: jsonText.length,
          contentStartsWithFence: contentStartsWithFence(content),
          appearsTruncated: false,
          ...baseDiag,
        }),
      },
    );
  }
}

/**
 * Normalize OpenAI-compatible message.content into a string for JSON extraction.
 * Supports: string, plain object, array of text parts. Never logs values.
 */
export function normalizeMessageContent(
  content: unknown,
  baseDiag?: Partial<SafeProviderShapeDiagnostics>,
): string {
  if (content === null || content === undefined) {
    throw new AiProviderError(AiErrorCode.AI_CONTENT_MISSING, "Provider message content missing", {
      retryable: false,
      diagnostics: emptyDiagnostics({
        stage: "content_missing",
        contentValueType: describeValueType(content),
        ...baseDiag,
      }),
    });
  }
  if (typeof content === "string") {
    if (!content.trim()) {
      throw new AiProviderError(AiErrorCode.AI_CONTENT_MISSING, "Provider message content empty", {
        retryable: false,
        diagnostics: emptyDiagnostics({
          stage: "content_empty_string",
          contentValueType: "string",
          contentCharLength: 0,
          ...baseDiag,
        }),
      });
    }
    return content;
  }
  if (typeof content === "object" && !Array.isArray(content)) {
    // Already a JSON object — stringify deterministically for the shared parser path.
    try {
      return JSON.stringify(content);
    } catch {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_NOT_STRING_OR_OBJECT,
        "Provider content object could not be serialized",
        {
          retryable: false,
          diagnostics: emptyDiagnostics({
            stage: "content_object_serialize",
            contentValueType: "object",
            ...baseDiag,
          }),
        },
      );
    }
  }
  if (Array.isArray(content)) {
    // OpenAI multi-part content: join text parts only.
    const parts: string[] = [];
    for (const part of content) {
      if (typeof part === "string") {
        parts.push(part);
        continue;
      }
      if (part && typeof part === "object") {
        const rec = part as Record<string, unknown>;
        if (typeof rec.text === "string") parts.push(rec.text);
        else if (typeof rec.content === "string") parts.push(rec.content);
      }
    }
    const joined = parts.join("").trim();
    if (!joined) {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_NOT_STRING_OR_OBJECT,
        "Provider content array has no extractable text",
        {
          retryable: false,
          diagnostics: emptyDiagnostics({
            stage: "content_array_no_text",
            contentValueType: "array",
            ...baseDiag,
          }),
        },
      );
    }
    return joined;
  }
  throw new AiProviderError(
    AiErrorCode.AI_CONTENT_NOT_STRING_OR_OBJECT,
    `Provider content has unexpected type: ${describeValueType(content)}`,
    {
      retryable: false,
      diagnostics: emptyDiagnostics({
        stage: "content_unexpected_type",
        contentValueType: describeValueType(content),
        ...baseDiag,
      }),
    },
  );
}

/** Strip one outer ``` / ```json fence when present; otherwise return input. */
export function stripSingleMarkdownJsonFence(text: string): string {
  const trimmed = text.trim();
  const fullFence = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/i.exec(trimmed);
  if (fullFence?.[1] != null) {
    return fullFence[1].trim();
  }
  // Opening fence only (possible truncation mid-fence body).
  const openOnly = /^```(?:json)?\s*\r?\n?([\s\S]*)$/i.exec(trimmed);
  if (openOnly?.[1] != null && !trimmed.endsWith("```")) {
    return openOnly[1].trim();
  }
  return trimmed;
}

type BalancedResult =
  | { ok: true; text: string }
  | { ok: false; reason: "prose" | "truncated" | "multiple" | "invalid" };

/**
 * Extract exactly one top-level JSON object from text.
 * Rejects leading/trailing non-whitespace outside that object (no prose wrapping).
 */
export function extractSingleBalancedObject(text: string): BalancedResult {
  const s = text.trim();
  if (!s) return { ok: false, reason: "prose" };

  const start = s.indexOf("{");
  if (start < 0) return { ok: false, reason: "prose" };
  // Reject non-whitespace before first brace (ambiguous prose wrapping).
  if (s.slice(0, start).trim().length > 0) {
    return { ok: false, reason: "prose" };
  }

  let depth = 0;
  let inString = false;
  let escape = false;
  let end = -1;
  for (let i = start; i < s.length; i += 1) {
    const ch = s[i]!;
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }

  if (end < 0) {
    // Opened object never closed.
    return { ok: false, reason: "truncated" };
  }

  const trailing = s.slice(end + 1).trim();
  if (trailing.length > 0) {
    // Another object or prose after first complete object.
    if (trailing.startsWith("{")) return { ok: false, reason: "multiple" };
    return { ok: false, reason: "prose" };
  }

  return { ok: true, text: s.slice(start, end + 1) };
}

export function looksTruncatedJson(text: string): boolean {
  const t = text.trim();
  if (!t.startsWith("{")) return false;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i]!;
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
  }
  return depth > 0 || inString;
}

export function isLikelyTruncatedFinishReason(reason: string | null | undefined): boolean {
  if (!reason) return false;
  const r = reason.toLowerCase();
  return r === "length" || r === "max_tokens" || r === "max_output_tokens";
}
