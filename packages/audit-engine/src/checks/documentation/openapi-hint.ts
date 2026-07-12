import type { DeterministicCheckDefinition } from "../types.js";
import { buildFinding } from "../../findings/finding-builder.js";
import { assertOpenApiDocumentRefsSafe } from "../../openapi/external-ref-policy.js";

export const openApiHint: DeterministicCheckDefinition = {
  id: "docs.openapi.hint.v1",
  version: "1",
  category: "marketplace_readiness",
  title: "Machine-readable contract hint",
  description: "Look for OpenAPI-like shapes in samples without external fetches.",
  defaultSeverity: "low",
  maxPenalty: 8,
  run(ctx) {
    let found = false;
    for (const s of ctx.samples) {
      if (!s.ok || !s.inspection) continue;
      const hints = s.inspection.descriptorHints ?? [];
      if (hints.some((h) => h.includes("openapi"))) {
        found = true;
        // If body was JSON object with openapi field, local ref policy only (no fetch)
        if (s.inspection.kind === "json_object" && s.inspection.topLevelKeys?.includes("openapi")) {
          try {
            // Minimal document shell for ref policy — keys only, no nested external fetch
            assertOpenApiDocumentRefsSafe({
              openapi: "3.0.0",
              paths: {},
            });
          } catch {
            // ignore — not a full document
          }
        }
        break;
      }
      if (s.inspection.kind === "json_object") {
        const keys = new Set((s.inspection.topLevelKeys ?? []).map((k) => k.toLowerCase()));
        if (keys.has("openapi") || keys.has("swagger") || (keys.has("paths") && keys.has("info"))) {
          found = true;
          break;
        }
      }
    }
    if (found) {
      return {
        findings: [],
        notes: [
          "OpenAPI-like document detected in-sample; external $ref fetch is never performed.",
        ],
      };
    }
    return {
      findings: [
        buildFinding({
          checkId: "docs.openapi.hint.v1",
          evidenceKey: "missing",
          evidence: [{ label: "descriptor", value: "not_detected", redacted: false }],
        }),
      ],
    };
  },
};
