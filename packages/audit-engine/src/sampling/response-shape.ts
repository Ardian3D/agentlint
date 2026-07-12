import type { ResponseShape } from "@agentlint/shared";

export type ResponseInspection = {
  kind: "json_object" | "json_array" | "text" | "html" | "empty" | "unknown";
  parseable: boolean;
  rootType: ResponseShape["rootType"];
  topLevelKeys?: string[];
  errorEnvelopeDetected?: boolean;
  stackTraceDetected?: boolean;
  secretPatternDetected?: boolean;
  secretTypes?: string[];
  internalPathDetected?: boolean;
  debugPageDetected?: boolean;
  descriptorHints?: string[];
  isJsonContentType: boolean;
  contentType: string | null;
  statusCode: number;
  byteLength: number;
  /** Transient — never persist. */
  bodyPreview?: string;
};

const MAX_KEYS = 40;
const MAX_KEY_LEN = 80;
const MAX_PREVIEW = 4096;

const STACK_RE =
  /\b(?:at\s+[\w.$<>]+\s+\([^)]+:\d+:\d+\)|Traceback \(most recent call last\)|Exception in thread)/;
const INTERNAL_PATH_RE =
  /(?:[A-Za-z]:\\(?:Users|Windows|Program Files)\\|\/(?:home|var|usr|etc|tmp)\/[\w./-]+)/;
const DEBUG_PAGE_RE =
  /(?:Whoops!|Django Debug|Spring Boot Error|RuntimeException|DEBUG\s*=\s*True|Traceback \(most recent call last\))/i;
const ERROR_ENVELOPE_KEYS = new Set([
  "error",
  "errors",
  "message",
  "code",
  "status",
  "detail",
  "details",
]);

export function inspectResponseBody(
  body: Buffer,
  options: { contentType: string | null; statusCode: number },
): ResponseInspection {
  const byteLength = body.byteLength;
  const contentType = options.contentType;
  const isJsonContentType = /json/i.test(contentType ?? "");

  if (byteLength === 0) {
    return {
      kind: "empty",
      parseable: true,
      rootType: "null",
      isJsonContentType,
      contentType,
      statusCode: options.statusCode,
      byteLength,
    };
  }

  const text = body.subarray(0, Math.min(body.length, MAX_PREVIEW)).toString("utf8");
  const looksHtml = /^\s*</.test(text) || /text\/html/i.test(contentType ?? "");
  if (looksHtml && !isJsonContentType) {
    return {
      kind: "html",
      parseable: false,
      rootType: "string",
      stackTraceDetected: STACK_RE.test(text),
      internalPathDetected: INTERNAL_PATH_RE.test(text),
      debugPageDetected: DEBUG_PAGE_RE.test(text),
      isJsonContentType,
      contentType,
      statusCode: options.statusCode,
      byteLength,
      bodyPreview: text.slice(0, 512),
    };
  }

  if (isJsonContentType || looksLikeJson(text)) {
    try {
      const parsed: unknown = JSON.parse(body.toString("utf8"));
      return inspectParsedJson(parsed, {
        contentType,
        statusCode: options.statusCode,
        byteLength,
        isJsonContentType,
        text,
      });
    } catch {
      return {
        kind: isJsonContentType ? "unknown" : "text",
        parseable: false,
        rootType: "unknown",
        isJsonContentType,
        contentType,
        statusCode: options.statusCode,
        byteLength,
        stackTraceDetected: STACK_RE.test(text),
        internalPathDetected: INTERNAL_PATH_RE.test(text),
      };
    }
  }

  return {
    kind: "text",
    parseable: true,
    rootType: "string",
    stackTraceDetected: STACK_RE.test(text),
    internalPathDetected: INTERNAL_PATH_RE.test(text),
    debugPageDetected: DEBUG_PAGE_RE.test(text),
    isJsonContentType,
    contentType,
    statusCode: options.statusCode,
    byteLength,
  };
}

function looksLikeJson(text: string): boolean {
  const t = text.trim();
  return (t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"));
}

function inspectParsedJson(
  parsed: unknown,
  meta: {
    contentType: string | null;
    statusCode: number;
    byteLength: number;
    isJsonContentType: boolean;
    text: string;
  },
): ResponseInspection {
  const base = {
    isJsonContentType: meta.isJsonContentType,
    contentType: meta.contentType,
    statusCode: meta.statusCode,
    byteLength: meta.byteLength,
    stackTraceDetected: STACK_RE.test(meta.text),
    internalPathDetected: INTERNAL_PATH_RE.test(meta.text),
    debugPageDetected: DEBUG_PAGE_RE.test(meta.text),
  };

  if (parsed === null) {
    return { ...base, kind: "json_object", parseable: true, rootType: "null" };
  }
  if (Array.isArray(parsed)) {
    return { ...base, kind: "json_array", parseable: true, rootType: "array" };
  }
  if (typeof parsed === "object") {
    const keys = Object.keys(parsed as object)
      .slice(0, MAX_KEYS)
      .map((k) => k.slice(0, MAX_KEY_LEN));
    const lower = new Set(keys.map((k) => k.toLowerCase()));
    let errorEnvelopeDetected = false;
    for (const k of ERROR_ENVELOPE_KEYS) {
      if (lower.has(k)) {
        errorEnvelopeDetected = true;
        break;
      }
    }
    const descriptorHints = detectDescriptorHints(keys, parsed as Record<string, unknown>);
    return {
      ...base,
      kind: "json_object",
      parseable: true,
      rootType: "object",
      topLevelKeys: keys,
      errorEnvelopeDetected,
      descriptorHints,
    };
  }
  if (typeof parsed === "string") {
    return { ...base, kind: "json_object", parseable: true, rootType: "string" };
  }
  if (typeof parsed === "number") {
    return { ...base, kind: "json_object", parseable: true, rootType: "number" };
  }
  if (typeof parsed === "boolean") {
    return { ...base, kind: "json_object", parseable: true, rootType: "boolean" };
  }
  return { ...base, kind: "unknown", parseable: true, rootType: "unknown" };
}

function detectDescriptorHints(keys: string[], obj: Record<string, unknown>): string[] {
  const hints: string[] = [];
  const lowerKeys = keys.map((k) => k.toLowerCase());
  if (lowerKeys.includes("openapi") || lowerKeys.includes("swagger")) {
    hints.push("openapi");
  }
  if (
    lowerKeys.includes("paths") &&
    (lowerKeys.includes("info") || lowerKeys.includes("openapi"))
  ) {
    hints.push("openapi_paths");
  }
  if (lowerKeys.includes("servers") && lowerKeys.includes("paths")) {
    hints.push("openapi_servers");
  }
  const str = JSON.stringify(obj).slice(0, 2000).toLowerCase();
  if (str.includes("openapi.json") || str.includes("swagger.json")) {
    hints.push("openapi_url_hint");
  }
  if (str.includes("/.well-known/")) {
    hints.push("well_known");
  }
  return hints;
}

export function toPersistedResponseShape(inspection: ResponseInspection): ResponseShape {
  return {
    rootType: inspection.rootType,
    topLevelKeys: inspection.topLevelKeys?.slice(0, 40),
    isJson:
      inspection.parseable &&
      (inspection.kind === "json_object" || inspection.kind === "json_array"),
  };
}
