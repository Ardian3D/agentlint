import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { PublicReportView } from "@agentlint/shared";
import { PageShell } from "../../../components/page-shell";
import { ReportView } from "../../../components/report-view";
import { ErrorState, LoadingState } from "../../../components/ui/empty-state";
import { StatusBadge } from "../../../components/ui/status-badge";
import { ButtonLink } from "../../../components/ui/buttons";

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
      reliability: 22,
      apiCorrectness: 18,
      securityHygiene: 16,
      agentUsability: 14,
      marketplaceReadiness: 12,
      capsApplied: [],
      scoreVersion: "score-v1",
    },
    engineVersion: "audit-engine-v1",
    scoreVersion: "score-v1",
    deterministic: true,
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

function processingShell(title: string, status: string, body: string) {
  return (
    <section className="al-card-soft p-6 sm:p-8" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <p className="al-section-label">Audit status</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
          <p className="text-sm text-[var(--al-color-charcoal-muted)]">
            Target:{" "}
            <span className="font-medium text-[var(--al-color-charcoal)]">api.example.com</span>
          </p>
        </div>
        <StatusBadge status={status} />
      </div>
      <div
        role="status"
        className="mt-8 rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-5 py-5"
      >
        <p className="font-semibold capitalize text-[var(--al-color-charcoal)]">
          {status.replace("_", " ")}
        </p>
        <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <ButtonLink href="/audit" variant="primary">
            Try another URL
          </ButtonLink>
          <ButtonLink href="/" variant="secondary">
            Back to home
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

export default async function VisualReviewPage({ params }: { params: Promise<{ state: string }> }) {
  const { state } = await params;

  let content: ReactNode;

  switch (state) {
    case "completed-report":
      content = <ReportView report={baseReport} />;
      break;
    case "ai-failed":
      content = (
        <ReportView
          report={{
            ...baseReport,
            publicHandle: "visualreviewhandleai02",
            ai: { status: "failed", label: "advisory_non_scoring", output: undefined },
          }}
        />
      );
      break;
    case "rejected":
      content = processingShell(
        "Target rejected",
        "rejected",
        "This target cannot be audited under the public-target safety policy.",
      );
      break;
    case "timeout":
      content = processingShell(
        "Audit timed out",
        "timed_out",
        "The audit did not finish within the allowed time window. Try again later.",
      );
      break;
    case "failed":
      content = processingShell(
        "Audit failed",
        "failed",
        "The audit could not be completed. You can start a new audit with a public URL.",
      );
      break;
    case "processing":
      content = (
        <LoadingState
          title="Running your audit"
          body="Validating target, sampling responses, and running deterministic checks. Optional AI guidance may follow."
        />
      );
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
          body="Use completed-report, ai-failed, rejected, timeout, failed, processing, or api-unavailable."
          actionHref="/"
          actionLabel="Back to home"
        />
      );
  }

  return (
    <PageShell>
      <div className="al-container-lg py-12 sm:py-16">
        <p className="mb-6 text-center text-xs font-medium uppercase tracking-[0.08em] text-[var(--al-color-charcoal-soft)]">
          Visual review mock · not a live audit
        </p>
        {content}
      </div>
    </PageShell>
  );
}
