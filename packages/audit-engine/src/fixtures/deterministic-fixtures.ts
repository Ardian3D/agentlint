import type { SampleResult } from "../sampling/execute-sample.js";
import type { ResponseInspection } from "../sampling/response-shape.js";

function baseInspection(
  partial: Partial<ResponseInspection> & Pick<ResponseInspection, "kind" | "rootType">,
): ResponseInspection {
  return {
    parseable: true,
    isJsonContentType: true,
    contentType: "application/json",
    statusCode: 200,
    byteLength: 32,
    ...partial,
  };
}

function okSample(
  index: number,
  url: string,
  inspection: ResponseInspection,
  extras: Partial<SampleResult> = {},
): SampleResult {
  return {
    sampleIndex: index,
    purpose: index === 0 ? "primary" : "reliability_repeat",
    url,
    ok: true,
    statusCode: inspection.statusCode,
    contentType: inspection.contentType,
    responseBytes: inspection.byteLength,
    dnsMs: 5,
    totalMs: 40 + index * 5,
    redirectChain: [],
    errorCode: null,
    inspection,
    finalProtocol: "https:",
    peerAddress: "93.184.216.34",
    ...extras,
  };
}

/**
 * Offline fixture samples for deterministic verification (no network).
 * Used only by internal fixture runner / tests.
 */
export function getFixtureSamples(name: string, primaryUrl: string): SampleResult[] {
  switch (name) {
    case "healthy_json":
      return [0, 1, 2].map((i) =>
        okSample(
          i,
          primaryUrl,
          baseInspection({
            kind: "json_object",
            rootType: "object",
            topLevelKeys: ["ok", "service", "version"],
            statusCode: 200,
            byteLength: 48,
          }),
        ),
      );

    case "invalid_json":
      return [0, 1, 2].map((i) =>
        okSample(
          i,
          primaryUrl,
          baseInspection({
            kind: "unknown",
            rootType: "unknown",
            parseable: false,
            isJsonContentType: true,
            contentType: "application/json",
            statusCode: 200,
            byteLength: 20,
          }),
        ),
      );

    case "secret_leak":
      return [0, 1, 2].map((i) =>
        okSample(
          i,
          primaryUrl,
          baseInspection({
            kind: "json_object",
            rootType: "object",
            topLevelKeys: ["ok", "api_key"],
            secretPatternDetected: true,
            secretTypes: ["api_key_field"],
            statusCode: 200,
            byteLength: 80,
          }),
        ),
      );

    case "stack_trace":
      return [0, 1, 2].map((i) =>
        okSample(
          i,
          primaryUrl,
          baseInspection({
            kind: "text",
            rootType: "string",
            parseable: true,
            isJsonContentType: false,
            contentType: "text/plain",
            stackTraceDetected: true,
            statusCode: 500,
            byteLength: 200,
          }),
          { statusCode: 500, contentType: "text/plain" },
        ),
      );

    case "inconsistent_status":
      return [
        okSample(
          0,
          primaryUrl,
          baseInspection({ kind: "json_object", rootType: "object", statusCode: 200 }),
        ),
        okSample(
          1,
          primaryUrl,
          baseInspection({ kind: "json_object", rootType: "object", statusCode: 503 }),
          { statusCode: 503 },
        ),
        okSample(
          2,
          primaryUrl,
          baseInspection({ kind: "json_object", rootType: "object", statusCode: 200 }),
        ),
      ];

    case "unreachable":
      return [0, 1, 2].map((i) => ({
        sampleIndex: i,
        purpose: i === 0 ? ("primary" as const) : ("reliability_repeat" as const),
        url: primaryUrl,
        ok: false,
        statusCode: null,
        contentType: null,
        responseBytes: null,
        dnsMs: null,
        totalMs: 15,
        redirectChain: [],
        errorCode: "TARGET_TIMEOUT",
        inspection: null,
        finalProtocol: null,
        peerAddress: null,
      }));

    default:
      throw new Error(`Unknown fixture: ${name}`);
  }
}

export const FIXTURE_NAMES = [
  "healthy_json",
  "invalid_json",
  "secret_leak",
  "stack_trace",
  "inconsistent_status",
  "unreachable",
] as const;

export type FixtureName = (typeof FIXTURE_NAMES)[number];
