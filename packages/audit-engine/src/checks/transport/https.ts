import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";

export const transportHttpsEnabled: DeterministicCheckDefinition = {
  id: "transport.https.enabled.v1",
  version: "1",
  category: "security_hygiene",
  title: "HTTPS enabled",
  description: "Target URL uses HTTPS.",
  defaultSeverity: "high",
  maxPenalty: 25,
  run(ctx) {
    if (ctx.protocol === "https:") return { findings: [] };
    return {
      findings: [
        buildFinding({
          checkId: "transport.https.enabled.v1",
          evidenceKey: "scheme",
          evidence: [{ label: "protocol", value: ctx.protocol, redacted: false }],
        }),
      ],
    };
  },
};

export const transportHttpsDowngrade: DeterministicCheckDefinition = {
  id: "transport.redirect.https_downgrade.v1",
  version: "1",
  category: "security_hygiene",
  title: "HTTPS downgrade redirect",
  description: "Successful samples must not end on HTTP when the target was HTTPS.",
  defaultSeverity: "critical",
  maxPenalty: 30,
  run(ctx) {
    if (ctx.protocol !== "https:") return { findings: [] };
    for (const s of ctx.samples) {
      if (s.ok && s.finalProtocol === "http:") {
        return {
          findings: [
            buildFinding({
              checkId: "transport.redirect.https_downgrade.v1",
              evidenceKey: `sample_${s.sampleIndex}`,
              evidence: [
                { label: "final_protocol", value: "http:", redacted: false },
                { label: "sampleIndex", value: String(s.sampleIndex), redacted: false },
              ],
            }),
          ],
        };
      }
    }
    return { findings: [] };
  },
};
