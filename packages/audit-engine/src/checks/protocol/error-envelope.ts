import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";

export const errorMachineReadable: DeterministicCheckDefinition = {
  id: "response.error.machine_readable.v1",
  version: "1",
  category: "agent_usability",
  title: "Machine-readable errors",
  description: "4xx/5xx responses should expose a structured error envelope when JSON.",
  defaultSeverity: "low",
  maxPenalty: 5,
  run(ctx) {
    for (const s of ctx.samples) {
      if (!s.ok || s.statusCode == null || s.statusCode < 400) continue;
      if (s.inspection?.kind === "html") {
        return {
          findings: [
            buildFinding({
              checkId: "response.error.machine_readable.v1",
              evidenceKey: "html_error",
              evidence: [
                { label: "statusCode", value: String(s.statusCode), redacted: false },
                { label: "kind", value: "html", redacted: false },
              ],
            }),
          ],
        };
      }
      if (
        s.inspection?.isJsonContentType &&
        s.inspection.parseable &&
        !s.inspection.errorEnvelopeDetected
      ) {
        return {
          findings: [
            buildFinding({
              checkId: "response.error.machine_readable.v1",
              evidenceKey: "json_without_envelope",
              evidence: [{ label: "statusCode", value: String(s.statusCode), redacted: false }],
            }),
          ],
        };
      }
    }
    return { findings: [] };
  },
};
