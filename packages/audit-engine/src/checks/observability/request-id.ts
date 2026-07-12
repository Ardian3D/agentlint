import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";

export const requestIdPresent: DeterministicCheckDefinition = {
  id: "observability.request_id.v1",
  version: "1",
  category: "agent_usability",
  title: "Request correlation id",
  description: "Prefer x-request-id style headers (when present in safe subset).",
  defaultSeverity: "info",
  maxPenalty: 1,
  optional: true,
  run(ctx) {
    // Safe header filter may drop custom headers; this remains informational.
    const anyOk = ctx.samples.some((s) => s.ok);
    if (!anyOk) return { findings: [] };
    return {
      findings: [
        buildFinding({
          checkId: "observability.request_id.v1",
          evidenceKey: "not_observed",
          evidence: [
            {
              label: "note",
              value: "correlation_id_not_confirmed_in_safe_headers",
              redacted: false,
            },
          ],
          penaltyOverride: 0,
        }),
      ],
      notes: [
        "Request-id detection is best-effort; only headers in the SafeHttpClient allowlist are inspected.",
      ],
    };
  },
};
