import type { FindingCategory, FindingDomain, Severity } from "@agentlint/shared";
import type { SampleResult } from "../sampling/execute-sample.js";

export type AuditCheckContext = {
  targetUrl: string;
  hostname: string;
  normalizedUrl: string;
  protocol: "http:" | "https:";
  samples: SampleResult[];
  /** True if target guard rejected before sampling. */
  rejected?: boolean;
  rejectionCode?: string | null;
};

export type CheckResult = {
  findings: FindingDomain[];
  /** Optional check-level notes that become limitations. */
  notes?: string[];
  /** Optional checks may fail without failing the audit. */
  optionalFailure?: boolean;
};

export type DeterministicCheckDefinition = {
  id: string;
  version: string;
  category: FindingCategory;
  title: string;
  description: string;
  defaultSeverity: Severity;
  maxPenalty: number;
  optional?: boolean;
  run(context: AuditCheckContext): Promise<CheckResult> | CheckResult;
};
