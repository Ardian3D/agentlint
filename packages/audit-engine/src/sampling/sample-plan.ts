import { MAX_SAMPLE_REQUESTS } from "../engine/versions.js";

export type SampleStep = {
  sampleIndex: number;
  purpose: "primary" | "reliability_repeat" | "discovery";
  url: string;
  method: "GET";
};

/**
 * Build a passive sample plan (max 3 requests per PRD §11.4).
 * Discovery is only added when safe hints are present and budget remains.
 */
export function buildSamplePlan(input: {
  primaryUrl: string;
  discoveryUrls?: string[];
  maxSamples?: number;
}): SampleStep[] {
  const max = Math.min(input.maxSamples ?? MAX_SAMPLE_REQUESTS, MAX_SAMPLE_REQUESTS);
  const steps: SampleStep[] = [];

  if (max >= 1) {
    steps.push({
      sampleIndex: 0,
      purpose: "primary",
      url: input.primaryUrl,
      method: "GET",
    });
  }
  if (max >= 2) {
    steps.push({
      sampleIndex: 1,
      purpose: "reliability_repeat",
      url: input.primaryUrl,
      method: "GET",
    });
  }

  const discovery = (input.discoveryUrls ?? []).filter(Boolean).slice(0, 1);
  if (max >= 3 && discovery[0]) {
    steps.push({
      sampleIndex: 2,
      purpose: "discovery",
      url: discovery[0]!,
      method: "GET",
    });
  } else if (max >= 3) {
    // Third reliability sample when no discovery target
    steps.push({
      sampleIndex: 2,
      purpose: "reliability_repeat",
      url: input.primaryUrl,
      method: "GET",
    });
  }

  return steps;
}

/** Small known-path allowlist — only used when primary response hints discovery. */
export const DISCOVERY_PATH_ALLOWLIST = Object.freeze([
  "/openapi.json",
  "/swagger.json",
  "/.well-known/agent.json",
]);

export function resolveDiscoveryCandidates(
  primaryOrigin: string,
  hints: string[] | undefined,
): string[] {
  if (!hints?.length) return [];
  const wantsOpenApi = hints.some((h) => h.includes("openapi") || h.includes("well_known"));
  if (!wantsOpenApi) return [];
  const origin = primaryOrigin.replace(/\/$/, "");
  return DISCOVERY_PATH_ALLOWLIST.map((p) => `${origin}${p}`);
}
