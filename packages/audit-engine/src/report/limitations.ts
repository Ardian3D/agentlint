export function buildBaseLimitations(options: {
  sampleCount: number;
  fixtureMode?: boolean;
}): string[] {
  const out = [
    "This is a passive public readiness scan, not a penetration test or formal security certification.",
    `Latency and reliability metrics are estimated from at most ${options.sampleCount} sample(s) and are not statistically significant p95 values.`,
    "Response bodies are inspected in memory only and are not persisted.",
    "DeepSeek AI enrichment is not part of the Phase 4 deterministic engine.",
    "x402 payment readiness checks are deferred to a later phase.",
  ];
  if (options.fixtureMode) {
    out.push("Results were produced from an internal development fixture (offline samples).");
  }
  return out;
}

export function mergeLimitations(...groups: Array<string[] | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of groups) {
    for (const item of g ?? []) {
      const t = item.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      out.push(t.slice(0, 500));
      if (out.length >= 50) return out;
    }
  }
  return out;
}
