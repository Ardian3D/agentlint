import type { SampleResult } from "../sampling/execute-sample.js";
import type { AuditCheckContext } from "../checks/types.js";

export type EngineAuditContext = AuditCheckContext & {
  auditId: string;
  requestId?: string;
  fixtureMode: boolean;
};

export function toCheckContext(ctx: EngineAuditContext): AuditCheckContext {
  return {
    targetUrl: ctx.targetUrl,
    hostname: ctx.hostname,
    normalizedUrl: ctx.normalizedUrl,
    protocol: ctx.protocol,
    samples: ctx.samples,
    rejected: ctx.rejected,
    rejectionCode: ctx.rejectionCode,
  };
}

export function successfulSamples(samples: SampleResult[]): SampleResult[] {
  return samples.filter((s) => s.ok);
}
