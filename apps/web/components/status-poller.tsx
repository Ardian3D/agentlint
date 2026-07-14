"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiClientError, fetchAuditStatus } from "../lib/api-client";
import { isTerminalAuditStatus, pollReducer, type PollState } from "../lib/polling";
import { publicTerminalMessage, safeDisplayUrl } from "../lib/presentation";
import { StatusBadge } from "./ui/status-badge";
import { ProgressStepper } from "./ui/progress-stepper";
import { RejectedState, TimeoutState, ErrorState } from "./ui/empty-state";

const STEPS = [
  { key: "validate", label: "Validating target" },
  { key: "sample", label: "Sampling responses" },
  { key: "checks", label: "Running checks" },
  { key: "finalize", label: "Finalizing report" },
  { key: "ai", label: "Optional AI guidance" },
] as const;

/**
 * Approximate step index from polling progress only.
 * Backend does not expose intermediate sub-steps — do not invent fake status enums.
 */
function approximateActiveStep(attempt: number, terminal: string | null): number {
  if (terminal === "completed") return STEPS.length - 1;
  if (terminal) return 0;
  if (attempt <= 1) return 0;
  if (attempt <= 3) return 1;
  if (attempt <= 6) return 2;
  if (attempt <= 10) return 3;
  return 4;
}

export function StatusPoller({
  publicHandle,
  initialDisplayUrl,
}: {
  publicHandle: string;
  initialDisplayUrl?: string;
}) {
  const router = useRouter();
  const [state, dispatch] = useReducer(pollReducer, { kind: "idle" } as PollState);
  const mounted = useRef(true);
  /**
   * Handle that returned a confirmed upstream 404 (not timeout/5xx).
   * Compared to publicHandle so a handle change clears "missing" without
   * setState during the publicHandle effect (react-hooks/set-state-in-effect).
   */
  const [missingForHandle, setMissingForHandle] = useState<string | null>(null);
  const confirmedMissing = missingForHandle === publicHandle;
  const [snapshot, setSnapshot] = useReducer(
    (
      prev: {
        status: string;
        displayUrl: string;
        message: string | null;
      },
      next: Partial<{ status: string; displayUrl: string; message: string | null }>,
    ) => ({ ...prev, ...next }),
    {
      status: "processing",
      displayUrl: initialDisplayUrl ?? "…",
      message: null,
    },
  );

  useEffect(() => {
    mounted.current = true;
    dispatch({ type: "start" });
    return () => {
      mounted.current = false;
      dispatch({ type: "stop" });
    };
  }, [publicHandle]);

  useEffect(() => {
    if (state.kind !== "polling" || confirmedMissing) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const status = await fetchAuditStatus(publicHandle);
        if (cancelled || !mounted.current) return;

        setSnapshot({
          status: status.status,
          displayUrl: status.target.displayUrl,
          message: null,
        });

        const terminal = isTerminalAuditStatus(status.status);
        dispatch({ type: "tick_ok", status: status.status, terminal });

        if (status.status === "completed") {
          // Same opaque handle for report path — never invent a different handle.
          router.replace(`/reports/${encodeURIComponent(publicHandle)}`);
        }
      } catch (error) {
        if (cancelled || !mounted.current) return;
        // Only true upstream 404 becomes "missing"; timeout/5xx keep processing UI.
        if (error instanceof ApiClientError && error.status === 404) {
          setMissingForHandle(publicHandle);
          dispatch({ type: "stop" });
          return;
        }
        const message =
          error instanceof ApiClientError
            ? error.status >= 500
              ? "Audit status is temporarily unavailable. Retrying…"
              : error.message
            : "Could not refresh audit status.";
        setSnapshot({ message });
        dispatch({ type: "tick_error", message });
      }
    }, state.nextDelayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state, publicHandle, router, confirmedMissing]);

  if (confirmedMissing) {
    return (
      <ErrorState
        title="Audit not found"
        body="This audit link is invalid or no longer available. If you just paid, return to the payment page and use Retry status check — you will not be charged again."
        actionHref="/audit?mode=paid"
        actionLabel="Return to paid audit"
        secondaryHref="/"
        secondaryLabel="Back to home"
      />
    );
  }

  const terminal =
    state.kind === "terminal"
      ? state.status
      : isTerminalAuditStatus(snapshot.status)
        ? snapshot.status
        : null;

  const attempt = state.kind === "polling" ? state.attempt : 0;
  const activeStep = approximateActiveStep(attempt, terminal);

  if (terminal === "rejected") {
    return (
      <RejectedState body={publicTerminalMessage("rejected")}>
        <p className="mt-4 break-all text-sm text-[var(--al-color-charcoal-muted)]">
          Target:{" "}
          <span className="font-medium text-[var(--al-color-charcoal)]">
            {safeDisplayUrl(snapshot.displayUrl, 80)}
          </span>
        </p>
      </RejectedState>
    );
  }

  if (terminal === "timed_out") {
    return (
      <TimeoutState body={publicTerminalMessage("timed_out")}>
        <p className="mt-4 break-all text-sm text-[var(--al-color-charcoal-muted)]">
          Target:{" "}
          <span className="font-medium text-[var(--al-color-charcoal)]">
            {safeDisplayUrl(snapshot.displayUrl, 80)}
          </span>
        </p>
      </TimeoutState>
    );
  }

  if (terminal && terminal !== "completed") {
    return (
      <ErrorState
        title="Audit failed"
        body={publicTerminalMessage(
          terminal as "rejected" | "timed_out" | "failed" | "processing" | "completed",
        )}
        actionHref="/audit"
        actionLabel="Try another URL"
        secondaryHref="/"
        secondaryLabel="Back to home"
        tone="warning"
      >
        <p className="mt-4 break-all text-sm text-[var(--al-color-charcoal-muted)]">
          Target:{" "}
          <span className="font-medium text-[var(--al-color-charcoal)]">
            {safeDisplayUrl(snapshot.displayUrl, 80)}
          </span>
        </p>
      </ErrorState>
    );
  }

  return (
    <section
      className="mx-auto w-full max-w-4xl rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] px-6 py-10 shadow-[var(--al-shadow-md)] sm:px-12 sm:py-14 lg:px-14 lg:py-16"
      aria-live="polite"
      aria-busy={!terminal}
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div className="min-w-0 max-w-xl space-y-4">
          <p className="al-section-label">Audit status</p>
          <h1 className="al-display text-[1.75rem] font-bold tracking-tight text-[var(--al-color-charcoal)] sm:text-3xl">
            Running your audit
          </h1>
          <p className="text-sm leading-7 text-[var(--al-color-charcoal-muted)] sm:text-[0.9375rem]">
            Target:{" "}
            <span className="break-all font-medium text-[var(--al-color-charcoal)]">
              {safeDisplayUrl(snapshot.displayUrl, 80)}
            </span>
          </p>
        </div>
        <StatusBadge status={terminal ?? "processing"} />
      </header>

      {/* Stepper — roomy horizontal band with clear separation */}
      <div className="mt-12 border-t border-[var(--al-color-border)] pt-12 sm:mt-14 sm:pt-14">
        <ProgressStepper steps={STEPS} activeIndex={activeStep} />
      </div>

      {/* Supporting copy — stacked below, generous padding */}
      <div className="mt-12 rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-6 py-6 sm:mt-14 sm:px-8 sm:py-7">
        <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">What is happening</p>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--al-color-charcoal-muted)]">
          Running passive public checks. This usually completes within about a minute. Steps are
          approximate based on progress — no fake percentage is shown.
        </p>
      </div>

      {snapshot.message && !terminal && (
        <p role="alert" className="mt-8 text-sm leading-6 text-[var(--al-color-warning)]">
          {snapshot.message} Retrying…
        </p>
      )}

      {state.kind === "error" && (
        <p role="alert" className="mt-8 text-sm leading-6 text-[var(--al-color-danger)]">
          {state.message}
        </p>
      )}

      <p className="mt-12 text-xs leading-6 text-[var(--al-color-charcoal-soft)] sm:mt-14">
        Share links use an opaque handle. Internal identifiers are never shown on this page.{" "}
        <Link
          href="/audit"
          className="underline underline-offset-2 hover:text-[var(--al-color-charcoal)]"
        >
          Return to audit form
        </Link>
      </p>
    </section>
  );
}
