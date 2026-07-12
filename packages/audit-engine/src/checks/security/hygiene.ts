import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";

export const secretPattern: DeterministicCheckDefinition = {
  id: "security.secret_pattern.v1",
  version: "1",
  category: "security_hygiene",
  title: "Secret pattern detection",
  description: "Detect secret-like patterns without storing values.",
  defaultSeverity: "critical",
  maxPenalty: 30,
  run(ctx) {
    const findings = [];
    for (const s of ctx.samples) {
      if (!s.inspection?.secretPatternDetected) continue;
      const types = s.inspection.secretTypes ?? ["unknown"];
      for (const type of types) {
        findings.push(
          buildFinding({
            checkId: "security.secret_pattern.v1",
            evidenceKey: type,
            evidence: [
              { label: "type", value: type, redacted: false },
              { label: "location", value: "response_body", redacted: false },
              { label: "sampleIndex", value: String(s.sampleIndex), redacted: false },
              { label: "redacted", value: "true", redacted: true },
            ],
          }),
        );
      }
      break;
    }
    return { findings };
  },
};

export const stackTrace: DeterministicCheckDefinition = {
  id: "security.stack_trace.v1",
  version: "1",
  category: "security_hygiene",
  title: "Stack trace exposure",
  description: "Detect stack-trace signatures in responses.",
  defaultSeverity: "high",
  maxPenalty: 15,
  run(ctx) {
    for (const s of ctx.samples) {
      if (s.inspection?.stackTraceDetected || s.inspection?.debugPageDetected) {
        return {
          findings: [
            buildFinding({
              checkId: "security.stack_trace.v1",
              evidenceKey: `sample_${s.sampleIndex}`,
              evidence: [
                { label: "sampleIndex", value: String(s.sampleIndex), redacted: false },
                { label: "signal", value: "stack_or_debug", redacted: false },
              ],
            }),
          ],
        };
      }
    }
    return { findings: [] };
  },
};

export const internalPath: DeterministicCheckDefinition = {
  id: "security.internal_path.v1",
  version: "1",
  category: "security_hygiene",
  title: "Internal path exposure",
  description: "Detect filesystem-like paths in responses.",
  defaultSeverity: "medium",
  maxPenalty: 12,
  run(ctx) {
    for (const s of ctx.samples) {
      if (s.inspection?.internalPathDetected) {
        return {
          findings: [
            buildFinding({
              checkId: "security.internal_path.v1",
              evidenceKey: `sample_${s.sampleIndex}`,
              evidence: [{ label: "sampleIndex", value: String(s.sampleIndex), redacted: false }],
            }),
          ],
        };
      }
    }
    return { findings: [] };
  },
};

export const securityHeaders: DeterministicCheckDefinition = {
  id: "security.headers.v1",
  version: "1",
  category: "security_hygiene",
  title: "Security headers",
  description: "Informational observation — SafeHttpClient only exposes a safe header subset.",
  defaultSeverity: "low",
  maxPenalty: 3,
  optional: true,
  run() {
    // Production SafeHttpResponse does not retain HSTS; emit informational limitation only.
    return {
      findings: [],
      notes: [
        "Detailed security-header inspection is limited to the safe response header subset retained by SafeHttpClient.",
      ],
    };
  },
};
