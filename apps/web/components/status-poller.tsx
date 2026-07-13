"use client";

import { useEffect, useReducer, useRef } from "react";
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
    if (state.kind !== "polling") return;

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
          router.replace(`/reports/${encodeURIComponent(publicHandle)}`);
        }
      } catch (error) {
        if (cancelled || !mounted.current) return;
        const message =
          error instanceof ApiClientError ? error.message : "Could not refresh audit status.";
        setSnapshot({ message });
        dispatch({ type: "tick_error", message });
      }
    }, state.nextDelayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state, publicHandle, router]);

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
    <section className="al-card-soft p-6 sm:p-8" aria-live="polite" aria-busy={!terminal}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <p className="al-section-label">Audit status</p>
          <h1 className="al-display text-2xl font-bold tracking-tight text-[var(--al-color-charcoal)] sm:text-3xl">
            Running your audit
          </h1>
          <p className="text-sm text-[var(--al-color-charcoal-muted)]">
            Target:{" "}
            <span className="break-all font-medium text-[var(--al-color-charcoal)]">
              {safeDisplayUrl(snapshot.displayUrl, 80)}
            </span>
          </p>
        </div>
        <StatusBadge status={terminal ?? "processing"} />
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <ProgressStepper steps={STEPS} activeIndex={activeStep} />
        <div className="rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-4 py-4 sm:px-5">
          <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">What is happening</p>
          <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
            Running passive public checks. This usually completes within about a minute. Steps are
            approximate based on progress — no fake percentage is shown.
          </p>
        </div>
      </div>

      {snapshot.message && !terminal && (
        <p role="alert" className="mt-5 text-sm text-[var(--al-color-warning)]">
          {snapshot.message} Retrying…
        </p>
      )}

      {state.kind === "error" && (
        <p role="alert" className="mt-5 text-sm text-[var(--al-color-danger)]">
          {state.message}
        </p>
      )}

      <p className="mt-8 text-xs text-[var(--al-color-charcoal-soft)]">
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
