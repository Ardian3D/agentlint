"use client";

/**
 * Optional AI advisory section on a completed deterministic report.
 * Polls public report read-only while status is pending; never mutates score.
 */

import type { PublicAiView, PublicReportView } from "@agentlint/shared";
import { aiStatusDetail, aiStatusLabel } from "../lib/presentation";
import { useAiAdvisoryStatus } from "../lib/use-ai-advisory-status";

export type AiAdvisoryCardProps = {
  publicHandle: string;
  initialAi: PublicAiView;
  /**
   * When false, render pending UI without network polling
   * (visual-review fixtures / offline demos).
   */
  pollEnabled?: boolean;
};

function AiSpinner({ reducedMotionHint = false }: { reducedMotionHint?: boolean }) {
  return (
    <span
      className={`al-ai-spinner${reducedMotionHint ? " al-ai-spinner--static" : ""}`}
      aria-hidden="true"
      data-testid="ai-advisory-spinner"
    />
  );
}

function AiSkeletonBlocks() {
  return (
    <div className="mt-5 space-y-5" aria-hidden="true" data-testid="ai-advisory-skeletons">
      <div>
        <div className="al-ai-skeleton-label">Summary</div>
        <div className="al-ai-skeleton al-ai-skeleton--line mt-2 w-full" />
        <div className="al-ai-skeleton al-ai-skeleton--line mt-2 w-5/6" />
        <div className="al-ai-skeleton al-ai-skeleton--line mt-2 w-4/6" />
      </div>
      <div>
        <div className="al-ai-skeleton-label">What to fix first</div>
        <div className="al-ai-skeleton al-ai-skeleton--block mt-2" />
        <div className="al-ai-skeleton al-ai-skeleton--block mt-2" />
      </div>
      <div>
        <div className="al-ai-skeleton-label">Implementation guidance</div>
        <div className="al-ai-skeleton al-ai-skeleton--block mt-2" />
        <div className="al-ai-skeleton al-ai-skeleton--block mt-2" />
      </div>
    </div>
  );
}

function CompletedAdvisory({ output }: { output: NonNullable<PublicAiView["output"]> }) {
  return (
    <div
      className="al-ai-advisory-content mt-5 space-y-5 text-sm leading-6"
      data-testid="ai-advisory-completed"
    >
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--al-color-lavender-deep)]">
        {aiStatusLabel("completed")}
      </p>
      <div>
        <h3 className="font-semibold text-[var(--al-color-charcoal)]">Summary</h3>
        <p className="mt-2 text-[var(--al-color-charcoal)]">{output.executiveSummary}</p>
      </div>
      <div>
        <h3 className="font-semibold text-[var(--al-color-charcoal)]">What to fix first</h3>
        <ol className="mt-2 list-decimal space-y-3 pl-5">
          {output.topPriorities.map((p) => (
            <li key={p.findingKey + p.rationale.slice(0, 24)}>
              <p className="font-medium text-[var(--al-color-charcoal)]">{p.suggestedAction}</p>
              <p className="text-[var(--al-color-charcoal-muted)]">{p.rationale}</p>
              <details className="mt-1 text-xs text-[var(--al-color-charcoal-soft)]">
                <summary>Related finding</summary>
                <p className="font-mono">
                  {p.findingKey === "none" ? "General guidance" : p.findingKey}
                </p>
              </details>
            </li>
          ))}
        </ol>
      </div>
      {output.implementationPlan?.length > 0 && (
        <div>
          <h3 className="font-semibold text-[var(--al-color-charcoal)]">Implementation guidance</h3>
          <ol className="mt-2 list-decimal space-y-3 pl-5">
            {output.implementationPlan.map((step) => (
              <li key={`plan-${step.order}-${step.action.slice(0, 24)}`}>
                <p className="font-medium text-[var(--al-color-charcoal)]">{step.action}</p>
                <p className="text-[var(--al-color-charcoal-muted)]">{step.expectedBenefit}</p>
                <details className="mt-1 text-xs text-[var(--al-color-charcoal-soft)]">
                  <summary>Related findings</summary>
                  <p className="font-mono">
                    {step.findingKeys.map((k) => (k === "none" ? "General" : k)).join(", ")}
                  </p>
                </details>
              </li>
            ))}
          </ol>
        </div>
      )}
      {output.strengths?.length > 0 && (
        <div>
          <h3 className="font-semibold">Strengths</h3>
          <ul className="mt-2 list-disc pl-5 text-[var(--al-color-charcoal-muted)]">
            {output.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-[var(--al-color-charcoal-soft)]">{output.limitationsNote}</p>
    </div>
  );
}

function PendingBody() {
  return (
    <div
      className="al-ai-pending mt-5 min-h-[14rem]"
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="ai-advisory-pending"
    >
      <div className="flex items-start gap-3">
        <AiSpinner />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">
            Preparing AI guidance…
          </p>
          <p className="text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
            We’re analyzing the audit findings and preparing prioritized remediation guidance.
          </p>
          <p className="text-xs leading-5 text-[var(--al-color-charcoal-soft)]">
            The audit score and findings are already complete.
          </p>
        </div>
      </div>
      <AiSkeletonBlocks />
    </div>
  );
}

function LongRunningBody({
  checking,
  onCheckAgain,
}: {
  checking: boolean;
  onCheckAgain: () => void;
}) {
  return (
    <div
      className="mt-5 space-y-3"
      role="status"
      aria-live="polite"
      data-testid="ai-advisory-long-running"
    >
      <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">
        AI guidance is taking longer than expected.
      </p>
      <p className="text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
        Your deterministic audit is complete. You can check again without rerunning the audit.
      </p>
      <button
        type="button"
        className="al-btn al-btn-secondary mt-1"
        onClick={onCheckAgain}
        disabled={checking}
        data-testid="ai-advisory-check-again"
      >
        {checking ? "Checking…" : "Check again"}
      </button>
    </div>
  );
}

function TerminalFallback({ status }: { status: PublicAiView["status"] }) {
  return (
    <div className="mt-4 space-y-2" role="status" data-testid={`ai-advisory-fallback-${status}`}>
      <p className="text-sm font-medium text-[var(--al-color-charcoal)]">{aiStatusLabel(status)}</p>
      {aiStatusDetail(status) && (
        <p className="text-sm text-[var(--al-color-charcoal-muted)]">{aiStatusDetail(status)}</p>
      )}
    </div>
  );
}

export function AiAdvisoryCard({
  publicHandle,
  initialAi,
  pollEnabled = true,
}: AiAdvisoryCardProps) {
  // Hook remounts cleanly when the opaque handle changes (route change).
  // Do not remount on AI status alone — pending→completed is handled in-hook.
  const { ai, phase, checking, checkAgain } = useAiAdvisoryStatus({
    publicHandle,
    initialAi,
    enabled: pollEnabled && initialAi.status === "pending",
  });

  const showPending = ai.status === "pending" && phase !== "window_elapsed";
  const showLongRunning = ai.status === "pending" && phase === "window_elapsed";
  const showCompleted = ai.status === "completed" && Boolean(ai.output);

  return (
    <section
      aria-labelledby="ai-heading"
      className="al-ai-card rounded-[var(--al-radius-xl)] border border-[rgba(109,91,208,0.28)] bg-[rgba(109,91,208,0.05)] p-6 sm:p-8"
      data-testid="ai-advisory-card"
      data-ai-status={ai.status}
      data-ai-phase={phase}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ai-heading" className="text-lg font-semibold tracking-tight">
          AI advisory
        </h2>
        <span className="inline-flex items-center rounded-full border border-[rgba(109,91,208,0.28)] bg-white px-2.5 py-0.5 text-xs font-medium text-[var(--al-color-lavender-deep)]">
          AI advisory — does not affect score
        </span>
      </div>

      {showCompleted && ai.output ? (
        <CompletedAdvisory output={ai.output} />
      ) : showPending ? (
        <PendingBody />
      ) : showLongRunning ? (
        <LongRunningBody checking={checking} onCheckAgain={() => void checkAgain()} />
      ) : (
        <TerminalFallback status={ai.status} />
      )}
    </section>
  );
}

/** Type guard helper for tests — report prop shape. */
export type ReportWithAi = Pick<PublicReportView, "publicHandle" | "ai">;
