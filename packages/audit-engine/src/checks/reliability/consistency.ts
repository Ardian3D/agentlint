import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";
import { SCORE_MODEL } from "../../scoring/score-model.js";

export const statusConsistent: DeterministicCheckDefinition = {
  id: "http.status.consistent.v1",
  version: "1",
  category: "reliability",
  title: "Status consistency",
  description: "Successful primary samples share the same status code.",
  defaultSeverity: "medium",
  maxPenalty: 10,
  run(ctx) {
    const primary = ctx.samples.filter(
      (s) => s.ok && s.statusCode != null && s.purpose !== "discovery",
    );
    if (primary.length < 2) return { findings: [] };
    const codes = new Set(primary.map((s) => s.statusCode));
    if (codes.size <= 1) return { findings: [] };
    return {
      findings: [
        buildFinding({
          checkId: "http.status.consistent.v1",
          evidenceKey: "status_set",
          evidence: [
            {
              label: "statuses",
              value: [...codes].sort().join(","),
              redacted: false,
            },
          ],
        }),
      ],
    };
  },
};

export const shapeConsistent: DeterministicCheckDefinition = {
  id: "response.shape.consistent.v1",
  version: "1",
  category: "api_correctness",
  title: "Response shape consistency",
  description: "Root types stay consistent across non-discovery samples.",
  defaultSeverity: "medium",
  maxPenalty: 10,
  run(ctx) {
    const samples = ctx.samples.filter((s) => s.ok && s.inspection && s.purpose !== "discovery");
    if (samples.length < 2) return { findings: [] };
    const roots = new Set(samples.map((s) => s.inspection!.rootType));
    if (roots.size <= 1) return { findings: [] };
    return {
      findings: [
        buildFinding({
          checkId: "response.shape.consistent.v1",
          evidenceKey: "root_types",
          evidence: [
            {
              label: "rootTypes",
              value: [...roots].sort().join(","),
              redacted: false,
            },
          ],
        }),
      ],
    };
  },
};

export const statusSuccess: DeterministicCheckDefinition = {
  id: "http.status.success.v1",
  version: "1",
  category: "reliability",
  title: "Success status",
  description: "Primary sample returns 2xx.",
  defaultSeverity: "high",
  maxPenalty: 25,
  run(ctx) {
    const primary = ctx.samples.find((s) => s.sampleIndex === 0);
    if (!primary?.ok || primary.statusCode == null) return { findings: [] };
    if (primary.statusCode >= 200 && primary.statusCode < 300) return { findings: [] };
    return {
      findings: [
        buildFinding({
          checkId: "http.status.success.v1",
          evidenceKey: `status_${primary.statusCode}`,
          evidence: [{ label: "statusCode", value: String(primary.statusCode), redacted: false }],
        }),
      ],
    };
  },
};

export const latencyAcceptable: DeterministicCheckDefinition = {
  id: "reliability.latency.v1",
  version: "1",
  category: "reliability",
  title: "Latency acceptable",
  description: "Median totalMs below soft threshold (estimate only).",
  defaultSeverity: "medium",
  maxPenalty: 10,
  run(ctx) {
    const totals = ctx.samples
      .filter((s) => s.ok && s.totalMs != null)
      .map((s) => s.totalMs!)
      .sort((a, b) => a - b);
    if (totals.length === 0) return { findings: [] };
    const mid = totals[Math.floor(totals.length / 2)]!;
    if (mid <= SCORE_MODEL.latencySoftMs) {
      return {
        findings: [],
        notes: ["Latency is estimated from a small sample set (≤3) and is not a statistical p95."],
      };
    }
    const penalty = mid >= SCORE_MODEL.latencyHardMs ? 10 : 5;
    return {
      findings: [
        buildFinding({
          checkId: "reliability.latency.v1",
          evidenceKey: "median_ms",
          penaltyOverride: penalty,
          evidence: [
            { label: "medianTotalMs", value: String(mid), redacted: false },
            { label: "sampleCount", value: String(totals.length), redacted: false },
          ],
        }),
      ],
      notes: ["Latency is estimated from a small sample set (≤3) and is not a statistical p95."],
    };
  },
};
