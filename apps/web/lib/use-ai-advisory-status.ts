"use client";

/**
 * Bounded AI advisory status refresh for a completed deterministic report.
 *
 * - GET public report only (fetchPublicReport)
 * - Never re-enrich, never provider, never rescan
 * - Single in-flight request; cancelled on unmount / terminal / window end
 *
 * Remount (via publicHandle key on the card) resets state — avoid setState-in-effect.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicAiView } from "@agentlint/shared";
import { fetchPublicReport } from "./api-client";
import {
  AI_ADVISORY_POLL_INTERVAL_MS,
  AI_ADVISORY_POLL_MAX_MS,
  hasAiAdvisoryPollWindowElapsed,
  isTerminalAiAdvisoryStatus,
  pickPublicAiView,
  shouldAutoPollAiAdvisory,
} from "./ai-advisory-polling";

export type AiAdvisoryPollUiPhase = "idle" | "polling" | "window_elapsed" | "terminal";

export type UseAiAdvisoryStatusOptions = {
  publicHandle: string;
  initialAi: PublicAiView;
  /** When false, never start automatic polling (visual fixtures / offline). */
  enabled?: boolean;
  intervalMs?: number;
  maxMs?: number;
  /** Injectable fetch for tests — must still be a public report read. */
  fetchReport?: (publicHandle: string) => Promise<{ ai: PublicAiView }>;
};

export type UseAiAdvisoryStatusResult = {
  ai: PublicAiView;
  phase: AiAdvisoryPollUiPhase;
  checking: boolean;
  /** Manual single status fetch (long-running “Check again”). */
  checkAgain: () => Promise<void>;
};

function initialPhase(status: PublicAiView["status"], enabled: boolean): AiAdvisoryPollUiPhase {
  if (isTerminalAiAdvisoryStatus(status)) return "terminal";
  if (enabled && status === "pending") return "polling";
  return "idle";
}

export function useAiAdvisoryStatus(
  options: UseAiAdvisoryStatusOptions,
): UseAiAdvisoryStatusResult {
  const {
    publicHandle,
    initialAi,
    enabled = true,
    intervalMs = AI_ADVISORY_POLL_INTERVAL_MS,
    maxMs = AI_ADVISORY_POLL_MAX_MS,
    fetchReport = fetchPublicReport,
  } = options;

  const [ai, setAi] = useState<PublicAiView>(initialAi);
  const [phase, setPhase] = useState<AiAdvisoryPollUiPhase>(() =>
    initialPhase(initialAi.status, enabled),
  );
  const [checking, setChecking] = useState(false);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  /** Set when the polling effect starts — never during pure render. */
  const startedAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiStatusRef = useRef(initialAi.status);
  const phaseRef = useRef(phase);

  useEffect(() => {
    aiStatusRef.current = ai.status;
  }, [ai.status]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const runFetch = useCallback(async (): Promise<PublicAiView | null> => {
    if (inFlightRef.current) return null;
    inFlightRef.current = true;
    try {
      const report = await fetchReport(publicHandle);
      if (!mountedRef.current) return null;
      const nextAi = pickPublicAiView(report);
      setAi(nextAi);
      aiStatusRef.current = nextAi.status;
      if (isTerminalAiAdvisoryStatus(nextAi.status)) {
        setPhase("terminal");
        phaseRef.current = "terminal";
      }
      return nextAi;
    } catch {
      return null;
    } finally {
      inFlightRef.current = false;
    }
  }, [fetchReport, publicHandle]);

  const checkAgain = useCallback(async () => {
    if (inFlightRef.current) return;
    setChecking(true);
    try {
      await runFetch();
      if (
        mountedRef.current &&
        !isTerminalAiAdvisoryStatus(aiStatusRef.current) &&
        phaseRef.current !== "polling"
      ) {
        setPhase("window_elapsed");
        phaseRef.current = "window_elapsed";
      }
    } finally {
      if (mountedRef.current) setChecking(false);
    }
  }, [runFetch]);

  // Automatic polling loop — only while phase is "polling".
  useEffect(() => {
    if (!enabled) return;
    if (phase !== "polling") return;
    if (isTerminalAiAdvisoryStatus(ai.status)) return;

    if (startedAtRef.current === 0) {
      startedAtRef.current = performance.now();
    }

    let cancelled = false;

    const schedule = (delayMs: number) => {
      if (timerRef.current != null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        void (async () => {
          if (cancelled || !mountedRef.current) return;

          const elapsed = performance.now() - startedAtRef.current;
          if (
            !shouldAutoPollAiAdvisory({
              status: aiStatusRef.current,
              elapsedMs: elapsed,
              maxMs,
            })
          ) {
            if (!isTerminalAiAdvisoryStatus(aiStatusRef.current)) {
              setPhase("window_elapsed");
              phaseRef.current = "window_elapsed";
            }
            return;
          }

          await runFetch();
          if (cancelled || !mountedRef.current) return;

          const elapsedAfter = performance.now() - startedAtRef.current;
          if (isTerminalAiAdvisoryStatus(aiStatusRef.current)) {
            return;
          }
          if (hasAiAdvisoryPollWindowElapsed(elapsedAfter, maxMs)) {
            setPhase("window_elapsed");
            phaseRef.current = "window_elapsed";
            return;
          }
          schedule(intervalMs);
        })();
      }, delayMs);
    };

    schedule(intervalMs);

    return () => {
      cancelled = true;
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [enabled, phase, ai.status, intervalMs, maxMs, runFetch]);

  return { ai, phase, checking, checkAgain };
}
