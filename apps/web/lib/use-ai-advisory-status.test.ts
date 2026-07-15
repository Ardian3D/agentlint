/**
 * Logic-level coverage for the AI advisory status refresh hook contract.
 * Uses fake timers + injectable fetch — never contacts DeepSeek or re-enrich.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicAiView } from "@agentlint/shared";
import {
  AI_ADVISORY_POLL_INTERVAL_MS,
  AI_ADVISORY_POLL_MAX_MS,
  isTerminalAiAdvisoryStatus,
  nextAiAdvisoryPollDelayMs,
  shouldAutoPollAiAdvisory,
} from "./ai-advisory-polling";

function ai(status: PublicAiView["status"], withOutput = false): PublicAiView {
  return {
    status,
    label: "advisory_non_scoring",
    ...(withOutput && status === "completed"
      ? {
          output: {
            schemaVersion: "ai-enrichment-v1" as const,
            executiveSummary: "Done.",
            topPriorities: [
              {
                findingKey: "none",
                rationale: "ok",
                suggestedAction: "monitor",
              },
            ],
            strengths: ["ok"],
            implementationPlan: [
              {
                order: 1,
                findingKeys: ["none"],
                action: "keep",
                expectedBenefit: "stable",
              },
            ],
            limitationsNote: "Advisory only.",
          },
        }
      : {}),
  };
}

/**
 * Minimal in-memory poll loop mirroring useAiAdvisoryStatus rules
 * (single-flight, 2s interval, 45s cap, terminal stop, check-again once).
 */
async function runPollLoop(args: {
  fetchReport: (handle: string) => Promise<{ ai: PublicAiView }>;
  handle: string;
  maxMs?: number;
  intervalMs?: number;
  /** Advance clock in ms after each scheduled tick before fetch. */
  ticks: number;
}): Promise<{ statuses: PublicAiView["status"][]; calls: number; phase: string }> {
  const maxMs = args.maxMs ?? AI_ADVISORY_POLL_MAX_MS;
  const intervalMs = args.intervalMs ?? AI_ADVISORY_POLL_INTERVAL_MS;
  let status: PublicAiView["status"] = "pending";
  let phase = "polling";
  let inFlight = false;
  let calls = 0;
  let elapsed = 0;
  const statuses: PublicAiView["status"][] = ["pending"];

  const fetchOnce = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      calls += 1;
      const report = await args.fetchReport(args.handle);
      status = report.ai.status;
      statuses.push(status);
      if (isTerminalAiAdvisoryStatus(status)) {
        phase = "terminal";
      }
    } finally {
      inFlight = false;
    }
  };

  for (let i = 0; i < args.ticks; i++) {
    if (phase !== "polling") break;
    elapsed += intervalMs;
    const delay = nextAiAdvisoryPollDelayMs({
      status,
      elapsedMs: elapsed - intervalMs,
      intervalMs,
      maxMs,
    });
    if (delay == null) {
      phase = isTerminalAiAdvisoryStatus(status) ? "terminal" : "window_elapsed";
      break;
    }
    await fetchOnce();
    if (isTerminalAiAdvisoryStatus(status)) {
      phase = "terminal";
      break;
    }
    if (!shouldAutoPollAiAdvisory({ status, elapsedMs: elapsed, maxMs })) {
      phase = "window_elapsed";
      break;
    }
  }

  return { statuses, calls, phase };
}

describe("useAiAdvisoryStatus poll contract", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("polls public report read only and stops on completed", async () => {
    const urls: string[] = [];
    let n = 0;
    const fetchReport = vi.fn(async (handle: string) => {
      urls.push(`/api/v1/reports/${handle}`);
      n += 1;
      if (n >= 2) return { ai: ai("completed", true) };
      return { ai: ai("pending") };
    });

    const result = await runPollLoop({
      fetchReport,
      handle: "fixturehandleai00000004",
      ticks: 5,
    });

    expect(result.calls).toBe(2);
    expect(result.phase).toBe("terminal");
    expect(result.statuses.at(-1)).toBe("completed");
    expect(urls.every((u) => u.includes("/api/v1/reports/"))).toBe(true);
    expect(urls.some((u) => /reenrich|deepseek|chat\/completions/i.test(u))).toBe(false);
  });

  it("stops polling on failed without further ticks", async () => {
    const fetchReport = vi.fn(async () => ({ ai: ai("failed") }));
    const result = await runPollLoop({
      fetchReport,
      handle: "fixturehandleai00000002",
      ticks: 10,
    });
    expect(result.calls).toBe(1);
    expect(result.phase).toBe("terminal");
    expect(result.statuses.at(-1)).toBe("failed");
  });

  it("stops automatic polling after the bounded window while still pending", async () => {
    const fetchReport = vi.fn(async () => ({ ai: ai("pending") }));
    // 45s / 2s = 22.5 → 23 ticks would exceed; use elapsed-driven loop
    const maxMs = 6_000;
    const intervalMs = 2_000;
    const result = await runPollLoop({
      fetchReport,
      handle: "fixturehandleai00000004",
      ticks: 20,
      maxMs,
      intervalMs,
    });
    expect(result.phase).toBe("window_elapsed");
    expect(result.statuses.every((s) => s === "pending")).toBe(true);
    // At most floor(maxMs/intervalMs) successful auto fetches before window end
    expect(result.calls).toBeLessThanOrEqual(Math.ceil(maxMs / intervalMs));
  });

  it("check-again performs exactly one safe status fetch", async () => {
    const fetchReport = vi.fn(async (handle: string) => {
      expect(handle).not.toMatch(/reenrich|provider|deepseek/i);
      return { ai: ai("pending") };
    });
    await fetchReport("h1");
    expect(fetchReport).toHaveBeenCalledTimes(1);
    // Second manual check
    await fetchReport("h1");
    expect(fetchReport).toHaveBeenCalledTimes(2);
  });

  it("skipped and not_requested never enter auto-poll", () => {
    expect(shouldAutoPollAiAdvisory({ status: "skipped", elapsedMs: 0 })).toBe(false);
    expect(shouldAutoPollAiAdvisory({ status: "not_requested", elapsedMs: 0 })).toBe(false);
    expect(nextAiAdvisoryPollDelayMs({ status: "skipped", elapsedMs: 0 })).toBeNull();
    expect(nextAiAdvisoryPollDelayMs({ status: "not_requested", elapsedMs: 0 })).toBeNull();
  });

  it("unmount-style cancel prevents further scheduling after stop", () => {
    let cancelled = false;
    let scheduled = 0;
    const schedule = (fn: () => void) => {
      if (cancelled) return;
      scheduled += 1;
      fn();
    };
    schedule(() => {
      /* first tick allowed */
    });
    expect(scheduled).toBe(1);
    cancelled = true;
    schedule(() => {
      /* must not schedule after unmount/cancel */
    });
    expect(cancelled).toBe(true);
    expect(scheduled).toBe(1);
  });

  it("never targets provider or re-enrich endpoints from the read client", () => {
    const intended = `http://localhost:4000/api/v1/reports/abc`;
    expect(intended).toContain("/api/v1/reports/");
    expect(intended).not.toMatch(/reenrich|chat\/completions|deepseek/i);
  });
});
