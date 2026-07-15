import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { PublicReportView } from "@agentlint/shared";
import { PageShell } from "../../../components/page-shell";
import { ReportView } from "../../../components/report-view";
import { ErrorState, RejectedState, TimeoutState } from "../../../components/ui/empty-state";
import { StatusBadge } from "../../../components/ui/status-badge";
import { ProgressStepper } from "../../../components/ui/progress-stepper";

export const metadata: Metadata = {
  title: "Visual review (internal)",
  robots: { index: false, follow: false, nocache: true },
};

/**
 * Presentation-only mock states for Phase 6 visual review screenshots.
 * Does not call the public API, does not bypass audit engine, and is noindex.
 */
const baseReport: PublicReportView = {
  schemaVersion: "public-report-v1",
  publicHandle: "visualreviewhandle0001",
  status: "completed",
  auditStatus: "completed",
  visibility: "unlisted",
  target: {
    displayUrl: "https://api.example.com/agent",
    hostname: "api.example.com",
    serviceName: "Example Agent API",
  },
  score: {
    overall: 82,
    grade: "B",
    breakdown: {
      reliability: 88,
      apiCorrectness: 84,
      securityHygiene: 79,
      agentUsability: 80,
      marketplaceReadiness: 76,
      capsApplied: [],
      scoreVersion: "score-v1",
    },
    engineVersion: "audit-engine-v1",
    scoreVersion: "score-v1",
    deterministic: true,
    scoreLabel: "readiness_score",
    scoreMeaning:
      "Readiness score reflects deterministic response quality for an available endpoint.",
  },
  endpointOutcome: {
    endpointOutcome: "success",
    readinessVerdict: "ready_with_attention",
    outcomeLabel: "200 OK",
    outcomeExplanation: "The requested endpoint returned a successful response.",
    httpStatusLabel: "200 OK",
    initialHttpStatus: 200,
    finalHttpStatus: 200,
    redirectCount: 0,
    outcomeReasonCode: "HTTP_200",
    scoreLabel: "readiness_score",
    scoreMeaning:
      "Readiness score reflects deterministic response quality for an available endpoint.",
    legacyDerived: false,
  },
  findings: [
    {
      findingKey: "sec.headers.missing",
      checkId: "sec.headers.missing",
      severity: "medium",
      category: "security_hygiene",
      title: "Missing recommended security header",
      summary: "A common security header was not observed on sampled responses.",
      evidence: [{ label: "header", value: "not observed", redacted: false }],
      remediation: "Add the recommended response header when serving public traffic.",
      confidence: "medium",
      source: "deterministic",
      references: [],
    },
    {
      findingKey: "agent.docs.optional",
      checkId: "agent.docs.optional",
      severity: "info",
      category: "agent_usability",
      title: "Optional machine-readable docs improvement",
      summary: "Additional discovery metadata could help agent callers.",
      evidence: [],
      remediation: "Publish clearer agent/MCP discovery metadata when available.",
      confidence: "low",
      source: "deterministic",
      references: [],
    },
  ],
  limitations: [
    "Passive public audit only.",
    "Limited sampling of a public endpoint at a point in time.",
  ],
  samplingSummary: { sampleCount: 3, medianTotalMs: 140, p95TotalMs: 220 },
  ai: {
    status: "completed",
    label: "advisory_non_scoring",
    output: {
      schemaVersion: "ai-enrichment-v1",
      executiveSummary:
        "The endpoint is reachable with good baseline readiness. Address medium hygiene findings first; treat info items as optional improvements.",
      topPriorities: [
        {
          findingKey: "sec.headers.missing",
          rationale: "Improves baseline hygiene for public callers.",
          suggestedAction: "Add the missing security header on public responses.",
        },
      ],
      strengths: ["Public endpoint reachable", "Stable sampled latency"],
      implementationPlan: [
        {
          order: 1,
          findingKeys: ["sec.headers.missing"],
          action: "Add security header",
          expectedBenefit: "Clearer public hygiene posture",
        },
      ],
      limitationsNote: "Advisory only; score is deterministic.",
    },
  },
  generatedAt: "2026-07-13T12:00:00.000Z",
  createdAt: "2026-07-13T11:59:00.000Z",
  completedAt: "2026-07-13T12:00:00.000Z",
  errorCode: null,
};

const PROCESSING_STEPS = [
  { key: "validate", label: "Validating target" },
  { key: "sample", label: "Sampling responses" },
  { key: "checks", label: "Running checks" },
  { key: "finalize", label: "Finalizing report" },
  { key: "ai", label: "Optional AI guidance" },
] as const;

function ProcessingFixture() {
  return (
    <section
      className="mx-auto w-full max-w-4xl rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] px-6 py-10 shadow-[var(--al-shadow-md)] sm:px-12 sm:py-14 lg:px-14 lg:py-16"
      aria-live="polite"
      aria-busy="true"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div className="min-w-0 max-w-xl space-y-4">
          <p className="al-section-label">Audit status</p>
          <h1 className="al-display text-[1.75rem] font-bold tracking-tight text-[var(--al-color-charcoal)] sm:text-3xl">
            Running your audit
          </h1>
          <p className="text-sm leading-7 text-[var(--al-color-charcoal-muted)] sm:text-[0.9375rem]">
            Target:{" "}
            <span className="break-all font-medium text-[var(--al-color-charcoal)]">
              https://api.example.com/agent
            </span>
          </p>
        </div>
        <StatusBadge status="processing" />
      </header>
      <div className="mt-12 border-t border-[var(--al-color-border)] pt-12 sm:mt-14 sm:pt-14">
        <ProgressStepper steps={PROCESSING_STEPS} activeIndex={2} />
      </div>
      <div className="mt-12 rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-6 py-6 sm:mt-14 sm:px-8 sm:py-7">
        <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">What is happening</p>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--al-color-charcoal-muted)]">
          Running passive public checks. This usually completes within about a minute. Steps are
          approximate based on progress — no fake percentage is shown.
        </p>
      </div>
    </section>
  );
}

export default async function VisualReviewPage({ params }: { params: Promise<{ state: string }> }) {
  const { state } = await params;

  let content: ReactNode;

  switch (state) {
    case "completed-report":
      content = <ReportView report={baseReport} aiPollEnabled={false} />;
      break;
    case "ai-failed":
      content = (
        <ReportView
          aiPollEnabled={false}
          report={{
            ...baseReport,
            publicHandle: "visualreviewhandleai02",
            ai: { status: "failed", label: "advisory_non_scoring", output: undefined },
          }}
        />
      );
      break;
    case "ai-skipped":
      content = (
        <ReportView
          aiPollEnabled={false}
          report={{
            ...baseReport,
            publicHandle: "visualreviewhandleai03",
            ai: { status: "skipped", label: "advisory_non_scoring", output: undefined },
          }}
        />
      );
      break;
    case "ai-pending":
      content = (
        <ReportView
          aiPollEnabled={false}
          report={{
            ...baseReport,
            publicHandle: "visualreviewhandleai04",
            ai: { status: "pending", label: "advisory_non_scoring", output: undefined },
          }}
        />
      );
      break;
    case "ai-legacy":
      content = (
        <ReportView
          aiPollEnabled={false}
          report={{
            ...baseReport,
            publicHandle: "visualreviewhandleai05",
            ai: { status: "not_requested", label: "advisory_non_scoring", output: undefined },
          }}
        />
      );
      break;
    case "rejected":
      content = (
        <RejectedState>
          <p className="mt-4 break-all text-sm text-[var(--al-color-charcoal-muted)]">
            Target:{" "}
            <span className="font-medium text-[var(--al-color-charcoal)]">api.example.com</span>
          </p>
        </RejectedState>
      );
      break;
    case "timeout":
      content = (
        <TimeoutState>
          <p className="mt-4 break-all text-sm text-[var(--al-color-charcoal-muted)]">
            Target:{" "}
            <span className="font-medium text-[var(--al-color-charcoal)]">api.example.com</span>
          </p>
        </TimeoutState>
      );
      break;
    case "failed":
      content = (
        <ErrorState
          title="Audit failed"
          body="The audit could not be completed. You can start a new audit with a public URL."
          actionHref="/audit"
          actionLabel="Try another URL"
          secondaryHref="/"
          secondaryLabel="Back to home"
          tone="warning"
        />
      );
      break;
    case "processing":
      content = <ProcessingFixture />;
      break;
    case "api-unavailable":
      content = (
        <ErrorState
          title="Service temporarily unavailable"
          body="The audit service could not be reached. Please try again in a moment."
        />
      );
      break;
    default:
      content = (
        <ErrorState
          title="Unknown visual review state"
          body="Use completed-report, ai-failed, ai-skipped, ai-pending, ai-legacy, rejected, timeout, failed, processing, or api-unavailable."
          actionHref="/"
          actionLabel="Back to home"
        />
      );
  }

  return (
    <PageShell>
      <div className="al-container py-14 sm:py-20 lg:py-24">
        <p className="mb-8 text-center text-xs font-medium uppercase tracking-[0.08em] text-[var(--al-color-charcoal-soft)] sm:mb-10">
          Visual review mock · not a live audit
        </p>
        {content}
      </div>
    </PageShell>
  );
}
