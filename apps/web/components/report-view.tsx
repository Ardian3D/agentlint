"use client";

import { useState } from "react";
import type { PublicReportView } from "@agentlint/shared";
import {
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
    try {
      await navigator.clipboard.writeText(url);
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
  const categories = [
    ["reliability", score.breakdown.reliability],
    ["api_correctness", score.breakdown.apiCorrectness],
    ["security_hygiene", score.breakdown.securityHygiene],
    ["agent_usability", score.breakdown.agentUsability],
    ["marketplace_readiness", score.breakdown.marketplaceReadiness],
  ] as const;

  return (
    <article className="space-y-6 sm:space-y-7">
      {/* Header + score ring */}
      <header className="al-card-soft p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0 flex-1 space-y-3">
            <Badge variant="lime">Readiness report</Badge>
            <h1 className="al-display text-2xl font-bold tracking-tight text-[var(--al-color-charcoal)] sm:text-3xl">
              {report.target.serviceName || report.target.hostname}
            </h1>
            <p className="break-all text-sm text-[var(--al-color-charcoal-muted)]">
              {safeDisplayUrl(report.target.displayUrl, 96)}
            </p>
            <p className="text-xs text-[var(--al-color-charcoal-soft)]">
              Audited{" "}
              {report.generatedAt
                ? new Date(report.generatedAt).toLocaleString()
                : report.completedAt
                  ? new Date(report.completedAt).toLocaleString()
                  : "—"}
            </p>
            <p className="text-xs text-[var(--al-color-charcoal-soft)]">
              Deterministic score · engine {score.engineVersion} · score model {score.scoreVersion}
            </p>
          </div>
          <ScoreRing overall={score.overall} grade={score.grade} size="lg" />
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

          {/* AI advisory — purple accent only here */}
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
            <p className="mt-2 text-sm text-[var(--al-color-charcoal-muted)]">
              {aiStatusLabel(report.ai.status)}. This section never changes the deterministic score
              or grade above.
            </p>

            {report.ai.status === "completed" && report.ai.output && (
              <div className="mt-5 space-y-5 text-sm leading-6">
                <p className="text-[var(--al-color-charcoal)]">
                  {report.ai.output.executiveSummary}
                </p>
                <div>
                  <h3 className="font-semibold text-[var(--al-color-charcoal)]">
                    Suggested priorities
                  </h3>
                  <ol className="mt-2 list-decimal space-y-3 pl-5">
                    {report.ai.output.topPriorities.map((p) => (
                      <li key={p.findingKey + p.rationale.slice(0, 24)}>
                        <p className="font-medium text-[var(--al-color-charcoal)]">
                          {p.suggestedAction}
                        </p>
                        <p className="text-[var(--al-color-charcoal-muted)]">{p.rationale}</p>
                        <details className="mt-1 text-xs text-[var(--al-color-charcoal-soft)]">
                          <summary>Related finding key</summary>
                          <p className="font-mono">
                            {p.findingKey === "none" ? "General guidance" : p.findingKey}
                          </p>
                        </details>
                      </li>
                    ))}
                  </ol>
                </div>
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
            )}

            {report.ai.status === "pending" && (
              <p className="mt-4 text-sm text-[var(--al-color-charcoal-muted)]">
                Guidance is still being prepared. Refresh later to check.
              </p>
            )}
            {(report.ai.status === "failed" || report.ai.status === "skipped") && (
              <div className="mt-4 rounded-[var(--al-radius-md)] border border-[rgba(109,91,208,0.2)] bg-white/80 px-4 py-3">
                <p className="text-sm font-medium text-[var(--al-color-charcoal)]">
                  AI guidance unavailable
                </p>
                <p className="mt-1 text-sm text-[var(--al-color-charcoal-muted)]">
                  Deterministic score and findings above remain complete without advisory guidance.
                </p>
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
