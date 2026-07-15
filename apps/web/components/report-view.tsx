"use client";

import { useState } from "react";
import type { PublicReportView } from "@agentlint/shared";
import {
  gradeDescriptionForOutcome,
  isReadyLikeVerdict,
  readinessVerdictLabel,
  reportShareSummary,
  scoreProductLabel,
  verdictBadgeVariant,
} from "../lib/endpoint-outcome-presentation";
import {
  aiStatusDetail,
  aiStatusLabel,
  groupFindingsBySeverity,
  humanizeCategory,
  isOptionalImprovement,
  publicTerminalMessage,
  safeDisplayUrl,
  severityPresentationLabel,
  shareReportPath,
} from "../lib/presentation";
import { Badge } from "./ui/badge";
import { ScoreRing } from "./ui/score-ring";
import { CategoryBar } from "./ui/category-bar";
import { ErrorState } from "./ui/empty-state";
import { PaymentProof } from "./payment-proof";

export function ReportView({ report }: { report: PublicReportView }) {
  const [copied, setCopied] = useState(false);
  const groups = groupFindingsBySeverity(report.findings);

  async function copyShareLink() {
    const path = shareReportPath(report.publicHandle);
    const url = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    const summary = reportShareSummary(report);
    const text = `${summary}\n${url}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  if (report.status !== "completed" || !report.score) {
    return (
      <ErrorState
        title="Report unavailable"
        body={publicTerminalMessage(report.status)}
        actionHref="/audit"
        actionLabel="Start a new audit"
      >
        <p className="mt-4 break-all text-sm text-[var(--al-color-charcoal-muted)]">
          Target:{" "}
          <span className="font-medium text-[var(--al-color-charcoal)]">
            {safeDisplayUrl(report.target.displayUrl, 80)}
          </span>
        </p>
      </ErrorState>
    );
  }

  const { score } = report;
  const outcome = report.endpointOutcome;
  const scoreLabel = outcome?.scoreLabel ?? score.scoreLabel ?? "readiness_score";
  const readyLike = outcome ? isReadyLikeVerdict(outcome.readinessVerdict) : true;
  const productScoreLabel = scoreProductLabel(scoreLabel);
  const gradeDesc = gradeDescriptionForOutcome(score.grade, scoreLabel);

  const categories = [
    ["reliability", score.breakdown.reliability],
    ["api_correctness", score.breakdown.apiCorrectness],
    ["security_hygiene", score.breakdown.securityHygiene],
    ["agent_usability", score.breakdown.agentUsability],
    ["marketplace_readiness", score.breakdown.marketplaceReadiness],
  ] as const;

  return (
    <article className="space-y-6 sm:space-y-7">
      {/* Hero: readiness verdict primary; hygiene score secondary when not ready */}
      <header className="al-card-soft p-6 sm:p-8" data-testid="report-hero">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0 flex-1 space-y-3">
            {outcome ? (
              <>
                <div
                  className="flex flex-wrap items-center gap-2"
                  data-testid="readiness-verdict-badge"
                >
                  <Badge variant={verdictBadgeVariant(outcome.readinessVerdict)}>
                    {readinessVerdictLabel(outcome.readinessVerdict).toUpperCase()}
                  </Badge>
                  {outcome.legacyDerived ? (
                    <Badge variant="muted">Legacy report classification</Badge>
                  ) : null}
                </div>
                <p
                  className="al-display text-2xl font-bold tracking-tight text-[var(--al-color-charcoal)] sm:text-3xl"
                  data-testid="endpoint-outcome-label"
                >
                  {outcome.httpStatusLabel ?? outcome.outcomeLabel}
                </p>
                <p className="max-w-2xl text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                  {outcome.outcomeExplanation}
                </p>
                {!readyLike ? (
                  <p
                    className="text-sm font-medium text-[var(--al-color-charcoal)]"
                    data-testid="hygiene-score-line"
                  >
                    {productScoreLabel}{" "}
                    <span className="tabular-nums">
                      {score.overall}/100 · Grade {score.grade}
                    </span>
                  </p>
                ) : null}
              </>
            ) : (
              <Badge variant="muted">Readiness report</Badge>
            )}
            <h1 className="text-lg font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-xl">
              {report.target.serviceName || report.target.hostname}
            </h1>
            <p className="break-all text-sm text-[var(--al-color-charcoal-muted)]">
              {safeDisplayUrl(report.target.displayUrl, 96)}
            </p>
            {outcome && outcome.redirectCount > 0 ? (
              <div
                className="rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-3 py-2 text-xs text-[var(--al-color-charcoal-muted)]"
                data-testid="redirect-transparency"
              >
                <p className="font-semibold text-[var(--al-color-charcoal)]">Redirect details</p>
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  {outcome.initialHttpStatus != null ? (
                    <li>Initial response: {outcome.initialHttpStatus}</li>
                  ) : null}
                  <li>Redirects followed: {outcome.redirectCount}</li>
                  {outcome.finalHttpStatus != null ? (
                    <li>Final response: {outcome.finalHttpStatus}</li>
                  ) : null}
                </ul>
              </div>
            ) : null}
            <p className="text-xs text-[var(--al-color-charcoal-soft)]">
              Audited{" "}
              {report.generatedAt
                ? new Date(report.generatedAt).toLocaleString()
                : report.completedAt
                  ? new Date(report.completedAt).toLocaleString()
                  : "—"}
            </p>
            <p className="text-xs text-[var(--al-color-charcoal-soft)]">
              Deterministic {productScoreLabel.toLowerCase()} · engine {score.engineVersion} · score
              model {score.scoreVersion}
            </p>
            {(score.scoreMeaning || outcome?.scoreMeaning) && (
              <p className="max-w-xl text-xs leading-5 text-[var(--al-color-charcoal-soft)]">
                {score.scoreMeaning ?? outcome?.scoreMeaning}
              </p>
            )}
          </div>
          <div className={readyLike ? "" : "opacity-90"}>
            <ScoreRing
              overall={score.overall}
              grade={score.grade}
              size={readyLike ? "lg" : "sm"}
              label={productScoreLabel}
              gradeCaption={gradeDesc}
              tone={readyLike ? "success" : "neutral"}
              ariaDescription={`${productScoreLabel} ${score.overall}, grade ${score.grade}. ${gradeDesc}. ${
                outcome
                  ? `Endpoint verdict: ${readinessVerdictLabel(outcome.readinessVerdict)}.`
                  : ""
              }`}
            />
            {!readyLike ? (
              <p className="mt-2 max-w-[8rem] text-center text-[0.65rem] leading-4 text-[var(--al-color-charcoal-muted)]">
                {productScoreLabel}
              </p>
            ) : null}
          </div>
        </div>
      </header>

      {report.paymentProof ? <PaymentProof proof={report.paymentProof} variant="report" /> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_14rem] lg:items-start">
        <div className="min-w-0 space-y-6 sm:space-y-7">
          {/* Category breakdown */}
          <section aria-labelledby="score-breakdown-heading" className="al-card-soft p-6 sm:p-8">
            <h2 id="score-breakdown-heading" className="text-lg font-semibold tracking-tight">
              Category breakdown
            </h2>
            <p className="mt-1 text-sm text-[var(--al-color-charcoal-muted)]">
              Scores are produced by deterministic checks only. Optional AI guidance does not change
              them.
            </p>
            <div className="mt-5 space-y-4">
              {categories.map(([key, value]) => (
                <CategoryBar key={key} label={humanizeCategory(key)} value={value} />
              ))}
            </div>
          </section>

          {/* Findings */}
          <section aria-labelledby="findings-heading" className="al-card-soft p-6 sm:p-8">
            <h2 id="findings-heading" className="text-lg font-semibold tracking-tight">
              Findings
            </h2>
            {groups.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--al-color-charcoal-muted)]">
                No findings were recorded for this audit.
              </p>
            ) : (
              <div className="mt-5 space-y-7">
                {groups.map((group) => (
                  <div key={group.severity}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold uppercase tracking-[0.06em] text-[var(--al-color-charcoal-muted)]">
                        {severityPresentationLabel(group.severity)}
                      </h3>
                      {isOptionalImprovement(group.severity) ? (
                        <Badge variant="muted">Optional improvement</Badge>
                      ) : null}
                    </div>
                    <ul className="mt-3 space-y-3">
                      {group.findings.map((f) => (
                        <li
                          key={f.findingKey}
                          className="rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] px-4 py-4 sm:px-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="font-semibold text-[var(--al-color-charcoal)]">
                              {f.title}
                            </p>
                            <Badge variant="muted">{humanizeCategory(f.category)}</Badge>
                          </div>
                          <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                            {f.summary}
                          </p>
                          <div className="mt-3 rounded-[var(--al-radius-md)] bg-[var(--al-color-surface-muted)] px-3 py-2.5 text-sm leading-6">
                            <span className="font-medium text-[var(--al-color-charcoal)]">
                              Remediation:
                            </span>{" "}
                            <span className="text-[var(--al-color-charcoal-muted)]">
                              {f.remediation}
                            </span>
                          </div>
                          <p className="mt-2 text-xs text-[var(--al-color-charcoal-soft)]">
                            Confidence: {f.confidence}
                          </p>
                          {f.evidence.length > 0 && (
                            <ul className="mt-3 space-y-1 text-xs text-[var(--al-color-charcoal-muted)]">
                              {f.evidence.map((e, idx) => (
                                <li key={`${f.findingKey}-${idx}`}>
                                  <span className="font-medium">{e.label}:</span>{" "}
                                  {e.redacted ? "[redacted]" : e.value}
                                </li>
                              ))}
                            </ul>
                          )}
                          <details className="mt-3 text-xs text-[var(--al-color-charcoal-soft)]">
                            <summary className="cursor-pointer font-medium text-[var(--al-color-charcoal-muted)]">
                              Technical details
                            </summary>
                            <p className="mt-2 font-mono">Finding key: {f.findingKey}</p>
                            <p className="font-mono">Check: {f.checkId}</p>
                          </details>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Limitations */}
          <section aria-labelledby="limitations-heading" className="al-card-soft p-6 sm:p-8">
            <h2 id="limitations-heading" className="text-lg font-semibold tracking-tight">
              Limitations
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
              {report.limitations.map((item) => (
                <li key={item}>{item}</li>
              ))}
              <li>Passive public audit only — no authenticated or destructive checks.</li>
              <li>Availability results are not long-term monitoring.</li>
            </ul>
          </section>

          {/* AI advisory — purple accent only here; never mutates score/verdict */}
          <section
            aria-labelledby="ai-heading"
            className="rounded-[var(--al-radius-xl)] border border-[rgba(109,91,208,0.28)] bg-[rgba(109,91,208,0.05)] p-6 sm:p-8"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="ai-heading" className="text-lg font-semibold tracking-tight">
                AI advisory
              </h2>
              <span className="inline-flex items-center rounded-full border border-[rgba(109,91,208,0.28)] bg-white px-2.5 py-0.5 text-xs font-medium text-[var(--al-color-lavender-deep)]">
                AI advisory — does not affect score
              </span>
            </div>

            {report.ai.status === "completed" && report.ai.output ? (
              <div className="mt-5 space-y-5 text-sm leading-6">
                <p className="text-xs font-medium uppercase tracking-wide text-[var(--al-color-lavender-deep)]">
                  {aiStatusLabel(report.ai.status)}
                </p>
                <div>
                  <h3 className="font-semibold text-[var(--al-color-charcoal)]">Summary</h3>
                  <p className="mt-2 text-[var(--al-color-charcoal)]">
                    {report.ai.output.executiveSummary}
                  </p>
                </div>
                <div>
                  <h3 className="font-semibold text-[var(--al-color-charcoal)]">
                    What to fix first
                  </h3>
                  <ol className="mt-2 list-decimal space-y-3 pl-5">
                    {report.ai.output.topPriorities.map((p) => (
                      <li key={p.findingKey + p.rationale.slice(0, 24)}>
                        <p className="font-medium text-[var(--al-color-charcoal)]">
                          {p.suggestedAction}
                        </p>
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
                {report.ai.output.implementationPlan?.length > 0 && (
                  <div>
                    <h3 className="font-semibold text-[var(--al-color-charcoal)]">
                      Implementation guidance
                    </h3>
                    <ol className="mt-2 list-decimal space-y-3 pl-5">
                      {report.ai.output.implementationPlan.map((step) => (
                        <li key={`plan-${step.order}-${step.action.slice(0, 24)}`}>
                          <p className="font-medium text-[var(--al-color-charcoal)]">
                            {step.action}
                          </p>
                          <p className="text-[var(--al-color-charcoal-muted)]">
                            {step.expectedBenefit}
                          </p>
                          <details className="mt-1 text-xs text-[var(--al-color-charcoal-soft)]">
                            <summary>Related findings</summary>
                            <p className="font-mono">
                              {step.findingKeys
                                .map((k) => (k === "none" ? "General" : k))
                                .join(", ")}
                            </p>
                          </details>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                {report.ai.output.strengths?.length > 0 && (
                  <div>
                    <h3 className="font-semibold">Strengths</h3>
                    <ul className="mt-2 list-disc pl-5 text-[var(--al-color-charcoal-muted)]">
                      {report.ai.output.strengths.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-xs text-[var(--al-color-charcoal-soft)]">
                  {report.ai.output.limitationsNote}
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-2" role="status">
                <p className="text-sm font-medium text-[var(--al-color-charcoal)]">
                  {aiStatusLabel(report.ai.status)}
                </p>
                {aiStatusDetail(report.ai.status) && (
                  <p className="text-sm text-[var(--al-color-charcoal-muted)]">
                    {aiStatusDetail(report.ai.status)}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Share */}
          <section className="al-card-soft p-6 sm:p-8">
            <h2 className="text-lg font-semibold tracking-tight">Share</h2>
            <p className="mt-2 text-sm text-[var(--al-color-charcoal-muted)]">
              This unlisted report is reachable only with the opaque share link. It is not listed in
              a public directory.
            </p>
            <button
              type="button"
              onClick={copyShareLink}
              className="al-btn al-btn-primary mt-4"
              aria-live="polite"
            >
              {copied ? "Link copied" : "Copy share link"}
            </button>
          </section>
        </div>

        {/* Compact side section navigation */}
        <nav
          className="hidden rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-4 lg:sticky lg:top-24 lg:block"
          aria-label="Report sections"
        >
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--al-color-charcoal-muted)]">
            On this report
          </p>
          <ul className="space-y-1 text-sm">
            {[
              { href: "#score-breakdown-heading", label: "Categories" },
              { href: "#findings-heading", label: "Findings" },
              { href: "#limitations-heading", label: "Limitations" },
              { href: "#ai-heading", label: "AI advisory" },
            ].map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="block rounded-[var(--al-radius-md)] px-2.5 py-2 text-[var(--al-color-charcoal-muted)] transition-colors hover:bg-[var(--al-color-surface-muted)] hover:text-[var(--al-color-charcoal)]"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </article>
  );
}
