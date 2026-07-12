import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";

export const httpReachable: DeterministicCheckDefinition = {
  id: "http.reachable.v1",
  version: "1",
  category: "reliability",
  title: "HTTP reachable",
  description: "At least one sample completed with an HTTP status.",
  defaultSeverity: "critical",
  maxPenalty: 60,
  run(ctx) {
    const anyOk = ctx.samples.some((s) => s.ok && s.statusCode != null);
    if (anyOk) return { findings: [] };
    return {
      findings: [
        buildFinding({
          checkId: "http.reachable.v1",
          evidenceKey: "unreachable",
          evidence: [
            {
              label: "error",
              value: ctx.samples[0]?.errorCode ?? ctx.rejectionCode ?? "no_response",
              redacted: false,
            },
          ],
        }),
      ],
    };
  },
};
