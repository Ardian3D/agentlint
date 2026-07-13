"use client";

import { useEffect, useReducer, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiClientError, fetchAuditStatus } from "../lib/api-client";
import { isTerminalAuditStatus, pollReducer, type PollState } from "../lib/polling";
import { publicTerminalMessage, safeDisplayUrl } from "../lib/presentation";
import { StatusBadge } from "./ui/status-badge";
import { ButtonLink } from "./ui/buttons";

const STEPS = [
  { key: "validate", label: "Validating target" },
  { key: "sample", label: "Sampling responses" },
  { key: "checks", label: "Running deterministic checks" },
  { key: "finalize", label: "Finalizing report" },
  { key: "ai", label: "Optional AI guidance" },
] as const;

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

  const activeStep = !terminal ? 2 : terminal === "completed" ? 4 : 1;

  return (
    <section
      className="al-card-glass al-border-glow al-noise relative p-6 sm:p-8"
      aria-live="polite"
      aria-busy={!terminal}
    >
      <div className="relative z-[1] flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <p className="al-section-label">Audit status</p>
          <h1 className="al-display text-2xl font-bold tracking-tight text-[var(--al-color-charcoal)] sm:text-3xl">
            {terminal && terminal !== "completed"
              ? terminal === "rejected"
                ? "Target rejected"
                : terminal === "timed_out"
                  ? "Audit timed out"
                  : "Audit failed"
              : "Running your audit"}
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

      {!terminal && (
        <div className="relative z-[1] mt-8">
          <ol className="space-y-3" aria-label="Audit progress steps">
            {STEPS.map((step, index) => {
              const done = index < activeStep;
              const current = index === activeStep;
              return (
                <li
                  key={step.key}
                  className={`flex items-center gap-3 rounded-[var(--al-radius-lg)] border px-4 py-3.5 text-sm transition duration-300 ${
                    current
                      ? "border-[rgba(124,108,240,0.45)] bg-[var(--al-color-lavender-soft)] shadow-[0_0_24px_rgba(124,108,240,0.12)]"
                      : done
                        ? "border-[var(--al-color-border)] bg-white"
                        : "border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] opacity-70"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      current
                        ? "bg-[var(--al-color-lavender-deep)] text-white"
                        : done
                          ? "bg-[var(--al-color-charcoal)] text-white"
                          : "bg-white text-[var(--al-color-charcoal-muted)]"
                    }`}
                    aria-hidden="true"
                  >
                    {done && !current ? "✓" : index + 1}
                  </span>
                  <span className={current ? "font-semibold text-[var(--al-color-charcoal)]" : ""}>
                    {step.label}
                    {current ? (
                      <span className="al-pulse ml-2 text-xs font-medium text-[var(--al-color-lavender-deep)]">
                        in progress
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="mt-5 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
            Running passive public checks. This usually completes within about a minute. Progress
            steps are approximate — no fake percentage is shown.
          </p>
        </div>
      )}

      {terminal && terminal !== "completed" && (
        <div
          role="status"
          className="mt-8 rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-5 py-5"
        >
          <p className="font-semibold capitalize text-[var(--al-color-charcoal)]">
            {terminal.replace("_", " ")}
          </p>
          <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
            {publicTerminalMessage(
              terminal as "rejected" | "timed_out" | "failed" | "processing" | "completed",
            )}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <ButtonLink href="/audit" variant="primary">
              Try another URL
            </ButtonLink>
            <ButtonLink href="/" variant="secondary">
              Back to home
            </ButtonLink>
          </div>
        </div>
      )}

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
