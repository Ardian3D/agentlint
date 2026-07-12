import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";

export const transportHttpsEnabled: DeterministicCheckDefinition = {
  id: "transport.https.enabled.v1",
  version: "1",
  category: "security_hygiene",
  title: "HTTPS enabled",
  description: "Target URL and successful samples use HTTPS.",
  defaultSeverity: "high",
  maxPenalty: 25,
  run(ctx) {
    const findings = [];
    if (ctx.protocol !== "https:") {
      findings.push(
        buildFinding({
          checkId: "transport.https.enabled.v1",
          evidenceKey: "scheme",
          evidence: [{ label: "protocol", value: ctx.protocol, redacted: false }],
        }),
      );
    }
    for (const s of ctx.samples) {
      if (s.ok && s.finalProtocol === "http:" && ctx.protocol === "https:") {
        findings.push(
          buildFinding({
            checkId: "transport.redirect.https_downgrade.v1",
            evidenceKey: `sample_${s.sampleIndex}`,
            evidence: [
              {
                label: "final_protocol",
                value: "http:",
                redacted: false,
              },
            ],
          }),
        );
        break;
      }
    }
    return { findings };
  },
};
