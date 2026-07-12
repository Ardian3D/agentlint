"use client";

import { useEffect, useReducer, useRef } from "react";
import { useRouter } from "next/navigation";
import { ApiClientError, fetchAuditStatus } from "../lib/api-client";
import { isTerminalAuditStatus, pollReducer, type PollState } from "../lib/polling";
import { publicTerminalMessage, safeDisplayUrl } from "../lib/presentation";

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

  return (
    <section
      className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]"
      aria-live="polite"
      aria-busy={!terminal}
    >
      <h1 className="text-2xl font-semibold tracking-tight text-[var(--al-color-charcoal)]">
        Audit status
      </h1>
      <p className="mt-2 text-sm text-[var(--al-color-charcoal-muted)]">
        Target:{" "}
        <span className="font-medium text-[var(--al-color-charcoal)] break-all">
          {safeDisplayUrl(snapshot.displayUrl, 80)}
        </span>
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <StatusBadge status={terminal ?? "processing"} />
        {!terminal && (
          <p className="text-sm text-[var(--al-color-charcoal-muted)]">
            Running passive public checks. This usually completes within about a minute.
          </p>
        )}
      </div>

      {terminal && terminal !== "completed" && (
        <div
          role="status"
          className="mt-6 rounded-[12px] border border-[var(--al-color-border)] bg-[var(--al-color-off-white)] px-4 py-4 text-sm leading-6 text-[var(--al-color-charcoal)]"
        >
          <p className="font-semibold capitalize">{terminal.replace("_", " ")}</p>
          <p className="mt-2 text-[var(--al-color-charcoal-muted)]">
            {publicTerminalMessage(
              terminal as "rejected" | "timed_out" | "failed" | "processing" | "completed",
            )}
          </p>
        </div>
      )}

      {snapshot.message && !terminal && (
        <p role="alert" className="mt-4 text-sm text-amber-800">
          {snapshot.message} Retrying…
        </p>
      )}

      {state.kind === "error" && (
        <p role="alert" className="mt-4 text-sm text-red-800">
          {state.message}
        </p>
      )}

      <p className="mt-6 text-xs text-[var(--al-color-charcoal-muted)]">
        Share links use an opaque handle. Internal identifiers are never shown on this page.
      </p>
    </section>
  );
}

function StatusBadge({ status }: { status: string }) {
  const label =
    status === "processing"
      ? "Processing"
      : status === "completed"
        ? "Completed"
        : status === "rejected"
          ? "Rejected"
          : status === "timed_out"
            ? "Timed out"
            : status === "failed"
              ? "Failed"
              : status;

  const color =
    status === "completed"
      ? "bg-[rgba(184,255,44,0.25)] text-[var(--al-color-charcoal)]"
      : status === "processing"
        ? "bg-[rgba(196,181,253,0.25)] text-[var(--al-color-charcoal)]"
        : "bg-red-50 text-red-900";

  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.06em] ${color}`}
    >
      {label}
    </span>
  );
}
