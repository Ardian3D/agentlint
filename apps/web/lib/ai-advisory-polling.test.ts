import { describe, expect, it, vi } from "vitest";
import type { PublicAiView, PublicReportView } from "@agentlint/shared";
import {
  AI_ADVISORY_FORBIDDEN_PATH_SNIPPETS,
  AI_ADVISORY_POLL_INTERVAL_MS,
  AI_ADVISORY_POLL_MAX_MS,
  AI_ADVISORY_STATUS_READ_PATH,
  assertDeterministicFieldsUnchanged,
  hasAiAdvisoryPollWindowElapsed,
  isSafeAiAdvisoryReadUrl,
  isTerminalAiAdvisoryStatus,
  nextAiAdvisoryPollDelayMs,
  pickPublicAiView,
  shouldAutoPollAiAdvisory,
} from "./ai-advisory-polling";

const sampleAi = (status: PublicAiView["status"], withOutput = false): PublicAiView => ({
  status,
  label: "advisory_non_scoring",
  ...(withOutput && status === "completed"
    ? {
        output: {
          schemaVersion: "ai-enrichment-v1" as const,
          executiveSummary: "Looks fine.",
          topPriorities: [
            {
              findingKey: "none",
              rationale: "No critical issues.",
              suggestedAction: "Keep monitoring.",
            },
          ],
          strengths: ["Reachable"],
          implementationPlan: [
            {
              order: 1,
              findingKeys: ["none"],
              action: "Maintain quality",
              expectedBenefit: "Stable readiness",
            },
          ],
          limitationsNote: "Advisory only.",
        },
      }
    : {}),
});

describe("ai advisory polling helpers", () => {
  it("uses ~2s interval and ~45s max window", () => {
    expect(AI_ADVISORY_POLL_INTERVAL_MS).toBe(2_000);
    expect(AI_ADVISORY_POLL_MAX_MS).toBe(45_000);
  });

  it("treats only pending as non-terminal", () => {
    expect(isTerminalAiAdvisoryStatus("pending")).toBe(false);
    for (const s of ["completed", "failed", "skipped", "not_requested"] as const) {
      expect(isTerminalAiAdvisoryStatus(s)).toBe(true);
    }
  });

  it("auto-polls only while pending and inside the window", () => {
    expect(shouldAutoPollAiAdvisory({ status: "pending", elapsedMs: 0 })).toBe(true);
    expect(shouldAutoPollAiAdvisory({ status: "pending", elapsedMs: 44_999 })).toBe(true);
    expect(shouldAutoPollAiAdvisory({ status: "pending", elapsedMs: 45_000 })).toBe(false);
    expect(shouldAutoPollAiAdvisory({ status: "completed", elapsedMs: 1_000 })).toBe(false);
    expect(shouldAutoPollAiAdvisory({ status: "failed", elapsedMs: 1_000 })).toBe(false);
    expect(shouldAutoPollAiAdvisory({ status: "skipped", elapsedMs: 1_000 })).toBe(false);
    expect(shouldAutoPollAiAdvisory({ status: "not_requested", elapsedMs: 1_000 })).toBe(false);
  });

  it("stops next delay after bounded window", () => {
    expect(nextAiAdvisoryPollDelayMs({ status: "pending", elapsedMs: 10_000 })).toBe(
      AI_ADVISORY_POLL_INTERVAL_MS,
    );
    expect(nextAiAdvisoryPollDelayMs({ status: "pending", elapsedMs: 45_000 })).toBeNull();
    expect(nextAiAdvisoryPollDelayMs({ status: "completed", elapsedMs: 0 })).toBeNull();
    expect(hasAiAdvisoryPollWindowElapsed(44_999)).toBe(false);
    expect(hasAiAdvisoryPollWindowElapsed(45_000)).toBe(true);
  });

  it("allows only public report read URLs — never re-enrich or provider paths", () => {
    const handle = "x2SGpZdBsRufcye1mgdqNQ";
    expect(
      isSafeAiAdvisoryReadUrl(
        `http://localhost:4000${AI_ADVISORY_STATUS_READ_PATH}${handle}`,
        handle,
      ),
    ).toBe(true);

    const forbidden = [
      `http://localhost:4000/api/v1/audits/${handle}/reenrich`,
      "https://api.deepseek.com/chat/completions",
      "http://localhost:4000/asp/v1/audit",
      `http://localhost:4000/api/v1/ai-enrich/${handle}`,
    ];
    for (const url of forbidden) {
      expect(isSafeAiAdvisoryReadUrl(url, handle)).toBe(false);
    }
    for (const snippet of AI_ADVISORY_FORBIDDEN_PATH_SNIPPETS) {
      expect(snippet.length).toBeGreaterThan(2);
    }
  });

  it("picks only the public AI view from a report payload", () => {
    const ai = sampleAi("completed", true);
    const view = pickPublicAiView({ ai });
    expect(view.status).toBe("completed");
    expect(view.output?.executiveSummary).toMatch(/fine/i);
    expect(JSON.stringify(view)).not.toMatch(/api[_-]?key|authorization|sk-/i);
    expect(JSON.stringify(view)).not.toMatch(/rawBody|raw_prompt|DEEPSEEK/i);
  });

  it("asserts deterministic score/findings/endpointOutcome unchanged across refresh", () => {
    const before = {
      score: { overall: 95, grade: "A" },
      findings: [{ findingKey: "a" }],
      endpointOutcome: { readinessVerdict: "not_ready" },
    };
    const same = {
      score: { overall: 95, grade: "A" },
      findings: [{ findingKey: "a" }],
      endpointOutcome: { readinessVerdict: "not_ready" },
    };
    const mutated = {
      score: { overall: 100, grade: "A" },
      findings: [{ findingKey: "a" }],
      endpointOutcome: { readinessVerdict: "not_ready" },
    };
    expect(assertDeterministicFieldsUnchanged(before, same)).toBe(true);
    expect(assertDeterministicFieldsUnchanged(before, mutated)).toBe(false);
  });

  it("simulates a single-flight poll loop: completed stops; no overlapping ticks", async () => {
    let inFlight = false;
    let calls = 0;
    let status: PublicAiView["status"] = "pending";
    const started = 0;
    let now = 0;

    const fetchOnce = async (next: PublicAiView["status"]) => {
      if (inFlight) return "skipped_overlap" as const;
      inFlight = true;
      calls += 1;
      await Promise.resolve();
      status = next;
      inFlight = false;
      return status;
    };

    // Tick 1 still pending
    expect(shouldAutoPollAiAdvisory({ status, elapsedMs: now - started })).toBe(true);
    const r1 = await fetchOnce("pending");
    expect(r1).toBe("pending");
    expect(calls).toBe(1);

    // Overlap guard
    inFlight = true;
    const rOverlap = await fetchOnce("completed");
    expect(rOverlap).toBe("skipped_overlap");
    expect(calls).toBe(1);
    inFlight = false;

    // Tick 2 completes → stop
    now = 4_000;
    expect(shouldAutoPollAiAdvisory({ status, elapsedMs: now - started })).toBe(true);
    await fetchOnce("completed");
    expect(status).toBe("completed");
    expect(shouldAutoPollAiAdvisory({ status, elapsedMs: now - started })).toBe(false);
    expect(nextAiAdvisoryPollDelayMs({ status, elapsedMs: now - started })).toBeNull();
    expect(calls).toBe(2);
  });

  it("simulates failed terminal stop and window-elapsed long-running path", async () => {
    let status: PublicAiView["status"] = "pending";
    // Window elapses while still pending
    expect(
      shouldAutoPollAiAdvisory({ status: "pending", elapsedMs: AI_ADVISORY_POLL_MAX_MS }),
    ).toBe(false);

    // Manual check-again: one fetch only
    const fetchReport = vi.fn(async (handle: string) => {
      expect(handle).toBe("handle");
      return { ai: sampleAi("pending") };
    });
    await fetchReport("handle");
    expect(fetchReport).toHaveBeenCalledTimes(1);

    status = "failed";
    expect(isTerminalAiAdvisoryStatus(status)).toBe(true);
    expect(shouldAutoPollAiAdvisory({ status, elapsedMs: 0 })).toBe(false);
  });

  it("public report DTO shape never carries secrets or raw AI content fields", () => {
    const dto: Pick<PublicReportView, "ai" | "score" | "findings"> = {
      score: {
        overall: 95,
        grade: "A",
        breakdown: {
          reliability: 85,
          apiCorrectness: 100,
          securityHygiene: 100,
          agentUsability: 97,
          marketplaceReadiness: 95,
          capsApplied: [],
          scoreVersion: "score-v1.1",
        },
        engineVersion: "audit-engine-v1",
        scoreVersion: "score-v1.1",
        deterministic: true,
      },
      findings: [],
      ai: sampleAi("completed", true),
    };
    const text = JSON.stringify(dto);
    expect(text).not.toMatch(/password|api_key|authorization|DEEPSEEK_API_KEY|Bearer /i);
    expect(text).not.toMatch(/rawBody|raw_prompt|system_fingerprint|providerAttempts/i);
    expect(dto.score?.overall).toBe(95);
  });
});
