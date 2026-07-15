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
    const codes = new Set(primary.map((s) => s.statusCode as number));
    if (codes.size <= 1) return { findings: [] };

    const statuses = [...codes].sort((a, b) => a - b);
    const successCount = primary.filter(
      (s) => (s.statusCode as number) >= 200 && (s.statusCode as number) < 300,
    ).length;
    const fiveXxCount = primary.filter((s) => (s.statusCode as number) >= 500).length;
    const successRatio = successCount / primary.length;
    // Severe: repeated 5xx or majority non-success — grade C ceiling via score caps.
    const severe = fiveXxCount >= 2 || successRatio < 0.5;

    return {
      findings: [
        buildFinding({
          checkId: "http.status.consistent.v1",
          // Stable key — must remain status_set for score-v1.1 calibration.
          evidenceKey: "status_set",
          severityOverride: severe ? "high" : "medium",
          penaltyOverride: severe ? 10 : 8,
          evidence: [
            {
              label: "statuses",
              value: statuses.join(","),
              redacted: false,
            },
            {
              label: "successRatio",
              value: `${successCount}/${primary.length}`,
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

/** Status-specific visitor copy — penalty/severity remain score-v1.1 catalog defaults. */
function nonSuccessStatusCopy(statusCode: number): {
  title: string;
  summary: string;
  remediation: string;
} {
  if (statusCode === 401) {
    return {
      title: "Endpoint requires authentication",
      summary: "The endpoint returned 401 Unauthorized for the audited request.",
      remediation:
        "Document authentication requirements for callers. Prefer machine-readable auth challenges. Do not remove authentication solely to improve an audit score.",
    };
  }
  if (statusCode === 403) {
    return {
      title: "Endpoint access was forbidden",
      summary: "The endpoint returned 403 Forbidden for the audited request.",
      remediation:
        "Document authorization or allowlisting requirements for public callers when intentional.",
    };
  }
  if (statusCode === 404) {
    return {
      title: "Endpoint returned 404 Not Found",
      summary: "The requested endpoint path was not found (HTTP 404).",
      remediation:
        "Verify the audited path is correct, publish or restore the endpoint, and update integration documentation.",
    };
  }
  if (statusCode === 410) {
    return {
      title: "Endpoint returned 410 Gone",
      summary: "The requested endpoint is no longer available (HTTP 410).",
      remediation:
        "Remove stale integrations or publish a replacement path with clear deprecation docs.",
    };
  }
  if (statusCode === 429) {
    return {
      title: "Endpoint is rate-limited",
      summary: "The endpoint returned 429 Too Many Requests for the audited request.",
      remediation:
        "Document retry policy for callers and return a clear Retry-After header when rate limiting.",
    };
  }
  if (statusCode >= 500 && statusCode < 600) {
    return {
      title: `Endpoint returned ${statusCode} server error`,
      summary: `The endpoint returned HTTP ${statusCode} (server error) for the audited request.`,
      remediation:
        "Fix the server-side failure, add health monitoring, and return a stable machine-readable error envelope.",
    };
  }
  if (statusCode >= 300 && statusCode < 400) {
    return {
      title: "Endpoint redirected before completing successfully",
      summary: `The endpoint returned HTTP ${statusCode} without completing a successful final response under audit policy.`,
      remediation:
        "Ensure redirect chains complete safely to a 2xx response, or return a direct success status for the audited path.",
    };
  }
  return {
    title: `Endpoint returned HTTP ${statusCode}`,
    summary: `Primary samples returned non-success HTTP status ${statusCode}.`,
    remediation:
      "Ensure the audited capability endpoint returns an appropriate success status when healthy.",
  };
}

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
    const copy = nonSuccessStatusCopy(primary.statusCode);
    const evidence: Array<{ label: string; value: string; redacted?: boolean }> = [
      { label: "statusCode", value: String(primary.statusCode), redacted: false },
      { label: "finalStatus", value: String(primary.statusCode), redacted: false },
    ];
    if (primary.redirectChain.length > 0) {
      const firstHop = primary.redirectChain[0];
      if (firstHop?.statusCode != null) {
        evidence.push({
          label: "initialStatus",
          value: String(firstHop.statusCode),
          redacted: false,
        });
      }
      evidence.push({
        label: "redirectCount",
        value: String(primary.redirectChain.length),
        redacted: false,
      });
    }
    return {
      findings: [
        buildFinding({
          checkId: "http.status.success.v1",
          evidenceKey: `status_${primary.statusCode}`,
          titleOverride: copy.title,
          summaryOverride: copy.summary,
          remediationOverride: copy.remediation,
          evidence,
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
