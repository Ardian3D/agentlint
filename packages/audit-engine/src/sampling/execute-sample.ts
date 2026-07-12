import { createSafeHttpClient, type SafeHttpClient } from "../safe-http/safe-http-client.js";
import { TargetSafetyError } from "../target-guard/errors.js";
import {
  inspectResponseBody,
  toPersistedResponseShape,
  type ResponseInspection,
} from "./response-shape.js";
import type { SampleStep } from "./sample-plan.js";
import { scanSecrets } from "../checks/security/secret-scan.js";

export type SampleResult = {
  sampleIndex: number;
  purpose: SampleStep["purpose"];
  url: string;
  ok: boolean;
  statusCode: number | null;
  contentType: string | null;
  responseBytes: number | null;
  dnsMs: number | null;
  totalMs: number | null;
  redirectChain: Array<{ url: string; statusCode?: number }>;
  errorCode: string | null;
  inspection: ResponseInspection | null;
  /** Protocol of final URL when successful. */
  finalProtocol: "http:" | "https:" | null;
  peerAddress: string | null;
};

export type SampleExecutor = (step: SampleStep) => Promise<SampleResult>;

/** Live executor — always production createSafeHttpClient (or injected production client). */
export function createLiveSampleExecutor(client?: SafeHttpClient): SampleExecutor {
  const http = client ?? createSafeHttpClient();
  return async (step) => {
    const started = Date.now();
    try {
      const res = await http.request({
        url: step.url,
        method: step.method,
        followRedirects: true,
      });
      const inspection = inspectResponseBody(res.body, {
        contentType: res.contentType,
        statusCode: res.statusCode,
      });
      const secrets = scanSecrets(res.body);
      if (secrets.detected) {
        inspection.secretPatternDetected = true;
        inspection.secretTypes = secrets.types;
      }
      // Drop raw body reference ASAP (res.body is local)
      const redirectChain = res.redirectChain.map((h) => ({
        url: h.to,
        statusCode: h.statusCode,
      }));
      const finalProtocol = res.finalUrl.startsWith("https:")
        ? ("https:" as const)
        : res.finalUrl.startsWith("http:")
          ? ("http:" as const)
          : null;

      return {
        sampleIndex: step.sampleIndex,
        purpose: step.purpose,
        url: step.url,
        ok: true,
        statusCode: res.statusCode,
        contentType: res.contentType,
        responseBytes: res.bodyByteLength,
        dnsMs: res.timings.dnsMs,
        totalMs: res.timings.totalMs,
        redirectChain,
        errorCode: null,
        inspection: {
          ...inspection,
          // never keep large preview in long-lived structures
          bodyPreview: undefined,
        },
        finalProtocol,
        peerAddress: res.peerAddress,
      };
    } catch (error) {
      const totalMs = Date.now() - started;
      const errorCode =
        error instanceof TargetSafetyError
          ? error.code
          : error instanceof Error
            ? error.name
            : "SAMPLE_FAILED";
      return {
        sampleIndex: step.sampleIndex,
        purpose: step.purpose,
        url: step.url,
        ok: false,
        statusCode: null,
        contentType: null,
        responseBytes: null,
        dnsMs: null,
        totalMs,
        redirectChain: [],
        errorCode,
        inspection: null,
        finalProtocol: null,
        peerAddress: null,
      };
    }
  };
}

export function sampleToRunMetadata(sample: SampleResult) {
  return {
    sampleIndex: sample.sampleIndex,
    statusCode: sample.statusCode,
    contentType: sample.contentType,
    responseBytes: sample.responseBytes,
    dnsMs: sample.dnsMs,
    totalMs: sample.totalMs,
    errorCode: sample.errorCode,
    responseShape: sample.inspection ? toPersistedResponseShape(sample.inspection) : null,
  };
}
