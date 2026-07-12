import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";

export const contentTypePresent: DeterministicCheckDefinition = {
  id: "http.content_type.present.v1",
  version: "1",
  category: "api_correctness",
  title: "Content-Type present",
  description: "Successful samples include Content-Type.",
  defaultSeverity: "medium",
  maxPenalty: 8,
  run(ctx) {
    const findings = [];
    for (const s of ctx.samples.filter((x) => x.ok)) {
      if (!s.contentType) {
        findings.push(
          buildFinding({
            checkId: "http.content_type.present.v1",
            evidenceKey: `sample_${s.sampleIndex}`,
            evidence: [{ label: "sampleIndex", value: String(s.sampleIndex), redacted: false }],
          }),
        );
        break;
      }
    }
    return { findings };
  },
};

export const contentTypeMatch: DeterministicCheckDefinition = {
  id: "http.content_type.match.v1",
  version: "1",
  category: "api_correctness",
  title: "Content-Type matches body",
  description: "JSON Content-Type implies parseable JSON; HTML is not claimed as JSON.",
  defaultSeverity: "high",
  maxPenalty: 15,
  run(ctx) {
    const findings = [];
    for (const s of ctx.samples) {
      if (!s.ok || !s.inspection) continue;
      const ct = s.contentType ?? "";
      if (/json/i.test(ct) && !s.inspection.parseable) {
        findings.push(
          buildFinding({
            checkId: "http.content_type.match.v1",
            evidenceKey: `sample_${s.sampleIndex}_json`,
            evidence: [
              { label: "contentType", value: ct.slice(0, 80), redacted: false },
              { label: "parseable", value: "false", redacted: false },
            ],
          }),
        );
        break;
      }
      if (/json/i.test(ct) && s.inspection.kind === "html") {
        findings.push(
          buildFinding({
            checkId: "http.content_type.match.v1",
            evidenceKey: `sample_${s.sampleIndex}_html`,
            evidence: [
              { label: "contentType", value: ct.slice(0, 80), redacted: false },
              { label: "kind", value: "html", redacted: false },
            ],
          }),
        );
        break;
      }
    }
    return { findings };
  },
};

export const jsonValid: DeterministicCheckDefinition = {
  id: "response.json.valid.v1",
  version: "1",
  category: "api_correctness",
  title: "Valid JSON when expected",
  description: "When Content-Type is JSON, body must parse.",
  defaultSeverity: "high",
  maxPenalty: 15,
  run(ctx) {
    const findings = [];
    for (const s of ctx.samples) {
      if (!s.ok || !s.inspection) continue;
      if (s.inspection.isJsonContentType && !s.inspection.parseable) {
        findings.push(
          buildFinding({
            checkId: "response.json.valid.v1",
            evidenceKey: `sample_${s.sampleIndex}`,
            evidence: [{ label: "sampleIndex", value: String(s.sampleIndex), redacted: false }],
          }),
        );
        break;
      }
    }
    return { findings };
  },
};
