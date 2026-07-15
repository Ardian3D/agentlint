/**
 * Derive endpoint outcome evidence from audit samples (engine-side).
 * Numeric score/grade remain independent (score-v1.1).
 */

import {
  deriveEndpointOutcome,
  type EndpointOutcome,
  type FindingDomain,
  type ReadinessVerdict,
  type ReportEndpointOutcomeFields,
} from "@agentlint/shared";
import type { SampleResult } from "../sampling/execute-sample.js";

export function buildEndpointOutcomeFromSamples(input: {
  samples: SampleResult[];
  findings: FindingDomain[];
  overallScore: number;
  rejectionCode?: string | null;
}): ReportEndpointOutcomeFields {
  const primary = input.samples.find((s) => s.sampleIndex === 0) ?? input.samples[0];
  const finalHttpStatus = primary?.statusCode ?? null;
  const redirectCount = primary?.redirectChain?.length ?? 0;
  const initialHttpStatus =
    redirectCount > 0 ? (primary?.redirectChain?.[0]?.statusCode ?? null) : finalHttpStatus;

  const derived = deriveEndpointOutcome({
    finalHttpStatus,
    initialHttpStatus,
    redirectCount,
    sampleOk: primary?.ok === true && finalHttpStatus != null,
    errorCode: primary?.errorCode ?? null,
    rejectionCode: input.rejectionCode ?? null,
    findings: input.findings,
    overallScore: input.overallScore,
  });

  return {
    endpointOutcome: derived.endpointOutcome as EndpointOutcome,
    readinessVerdict: derived.readinessVerdict as ReadinessVerdict,
    initialHttpStatus: derived.initialHttpStatus,
    finalHttpStatus: derived.finalHttpStatus,
    redirectCount: derived.redirectCount,
    outcomeReasonCode: derived.outcomeReasonCode,
  };
}
