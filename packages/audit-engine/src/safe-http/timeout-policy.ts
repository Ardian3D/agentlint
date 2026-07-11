import type { TargetSafetyConfig } from "../target-guard/types.js";

export type RequestTimeoutBudget = {
  connectMs: number;
  headersMs: number;
  bodyMs: number;
  totalMs: number;
  requestMs: number;
};

export function buildTimeoutBudget(config: TargetSafetyConfig): RequestTimeoutBudget {
  return {
    connectMs: config.connectTimeoutMs,
    headersMs: config.headersTimeoutMs,
    bodyMs: config.bodyTimeoutMs,
    totalMs: Math.min(config.totalTimeoutMs, config.requestTimeoutMs * 3),
    requestMs: config.requestTimeoutMs,
  };
}
