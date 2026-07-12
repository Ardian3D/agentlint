"use client";

import { useState } from "react";
import type { PublicReportView } from "@agentlint/shared";
import {
  aiStatusLabel,
  gradeDescription,
  groupFindingsBySeverity,
  humanizeCategory,
  isOptionalImprovement,
  publicTerminalMessage,
  safeDisplayUrl,
  severityPresentationLabel,
  shareReportPath,
} from "../lib/presentation";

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
      <section className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
        <h1 className="text-2xl font-semibold">Report unavailable</h1>
        <p className="mt-3 text-sm text-[var(--al-color-charcoal-muted)]">
          {publicTerminalMessage(report.status)}
        </p>
        <p className="mt-4 text-sm">
          Target:{" "}
          <span className="break-all font-medium">
            {safeDisplayUrl(report.target.displayUrl, 80)}
          </span>
        </p>
      </section>
    );
  }

  const { score } = report;

  return (
    <article className="space-y-8">
      <header className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal-muted)]">
              Readiness report
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-3xl">
              {report.target.serviceName || report.target.hostname}
            </h1>
            <p className="break-all text-sm text-[var(--al-color-charcoal-muted)]">
              {safeDisplayUrl(report.target.displayUrl, 96)}
            </p>
            <p className="text-xs text-[var(--al-color-charcoal-muted)]">
              Audited{" "}
              {report.generatedAt
                ? new Date(report.generatedAt).toLocaleString()
                : report.completedAt
                  ? new Date(report.completedAt).toLocaleString()
                  : "—"}
            </p>
          </div>
          <div
            className="flex min-w-[140px] flex-col items-center justify-center rounded-[16px] bg-[var(--al-color-charcoal)] px-6 py-5 text-white"
            aria-label={`Overall score ${score.overall} grade ${score.grade}`}
          >
            <p className="text-4xl font-semibold tabular-nums">{score.overall}</p>
            <p className="mt-1 text-sm font-semibold">Grade {score.grade}</p>
            <p className="mt-2 text-center text-xs text-white/70">
              {gradeDescription(score.grade)}
            </p>
          </div>
        </div>
        <p className="mt-4 text-xs text-[var(--al-color-charcoal-muted)]">
          Deterministic score · engine {score.engineVersion} · score model {score.scoreVersion}
        </p>
      </header>

      <section
        aria-labelledby="score-breakdown-heading"
        className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]"
      >
        <h2 id="score-breakdown-heading" className="text-lg font-semibold">
          Category breakdown
        </h2>
        <p className="mt-1 text-sm text-[var(--al-color-charcoal-muted)]">
          Scores are produced by deterministic checks only. Optional AI guidance does not change
          them.
        </p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["reliability", score.breakdown.reliability],
              ["api_correctness", score.breakdown.apiCorrectness],
              ["security_hygiene", score.breakdown.securityHygiene],
              ["agent_usability", score.breakdown.agentUsability],
              ["marketplace_readiness", score.breakdown.marketplaceReadiness],
            ] as const
          ).map(([key, value]) => (
            <li
              key={key}
              className="flex items-center justify-between rounded-[12px] border border-[var(--al-color-border)] px-4 py-3 text-sm"
            >
              <span>{humanizeCategory(key)}</span>
              <span
                className="font-semibold tabular-nums"
                aria-label={`${humanizeCategory(key)} ${value}`}
              >
                {value}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="findings-heading"
        className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]"
      >
        <h2 id="findings-heading" className="text-lg font-semibold">
          Findings
        </h2>
        {groups.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--al-color-charcoal-muted)]">
            No findings were recorded for this audit.
          </p>
        ) : (
          <div className="mt-5 space-y-6">
            {groups.map((group) => (
              <div key={group.severity}>
                <h3 className="text-sm font-semibold uppercase tracking-[0.06em] text-[var(--al-color-charcoal-muted)]">
                  {severityPresentationLabel(group.severity)}
                  {isOptionalImprovement(group.severity) ? " · not urgent" : ""}
                </h3>
                <ul className="mt-3 space-y-3">
                  {group.findings.map((f) => (
                    <li
                      key={f.findingKey}
                      className="rounded-[12px] border border-[var(--al-color-border)] px-4 py-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="font-semibold text-[var(--al-color-charcoal)]">{f.title}</p>
                        <span className="rounded-full bg-[var(--al-color-off-white)] px-2 py-0.5 text-xs font-medium">
                          {humanizeCategory(f.category)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                        {f.summary}
                      </p>
                      <p className="mt-3 text-sm leading-6">
                        <span className="font-medium">Remediation:</span> {f.remediation}
                      </p>
                      <p className="mt-2 text-xs text-[var(--al-color-charcoal-muted)]">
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
                      <details className="mt-3 text-xs text-[var(--al-color-charcoal-muted)]">
                        <summary className="cursor-pointer font-medium">Technical details</summary>
                        <p className="mt-2">Finding key: {f.findingKey}</p>
                        <p>Check: {f.checkId}</p>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section
        aria-labelledby="limitations-heading"
        className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]"
      >
        <h2 id="limitations-heading" className="text-lg font-semibold">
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

      <section
        aria-labelledby="ai-heading"
        className="rounded-[16px] border-2 border-dashed border-[rgba(196,181,253,0.8)] bg-[rgba(196,181,253,0.08)] p-6"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="ai-heading" className="text-lg font-semibold">
            Optional AI guidance
          </h2>
          <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--al-color-charcoal-muted)]">
            Advisory · non-scoring
          </span>
        </div>
        <p className="mt-2 text-sm text-[var(--al-color-charcoal-muted)]">
          {aiStatusLabel(report.ai.status)}. This section never changes the deterministic score or
          grade above.
        </p>

        {report.ai.status === "completed" && report.ai.output && (
          <div className="mt-4 space-y-4 text-sm leading-6">
            <p>{report.ai.output.executiveSummary}</p>
            <div>
              <h3 className="font-semibold">Suggested priorities</h3>
              <ol className="mt-2 list-decimal space-y-2 pl-5">
                {report.ai.output.topPriorities.map((p) => (
                  <li key={p.findingKey + p.rationale.slice(0, 24)}>
                    <p className="font-medium">{p.suggestedAction}</p>
                    <p className="text-[var(--al-color-charcoal-muted)]">{p.rationale}</p>
                    <details className="mt-1 text-xs">
                      <summary>Related finding key</summary>
                      <p>{p.findingKey === "none" ? "General guidance" : p.findingKey}</p>
                    </details>
                  </li>
                ))}
              </ol>
            </div>
            {report.ai.output.strengths?.length > 0 && (
              <div>
                <h3 className="font-semibold">Strengths</h3>
                <ul className="mt-2 list-disc pl-5">
                  {report.ai.output.strengths.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-[var(--al-color-charcoal-muted)]">
              {report.ai.output.limitationsNote}
            </p>
          </div>
        )}

        {report.ai.status === "pending" && (
          <p className="mt-3 text-sm">Guidance is still being prepared. Refresh later to check.</p>
        )}
        {(report.ai.status === "failed" || report.ai.status === "skipped") && (
          <p className="mt-3 text-sm">
            Deterministic results above remain complete without advisory guidance.
          </p>
        )}
      </section>

      <section className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
        <h2 className="text-lg font-semibold">Share</h2>
        <p className="mt-2 text-sm text-[var(--al-color-charcoal-muted)]">
          This unlisted report is reachable only with the opaque share link. It is not listed in a
          public directory.
        </p>
        <button
          type="button"
          onClick={copyShareLink}
          className="mt-4 inline-flex items-center justify-center rounded-[12px] border border-[var(--al-color-border)] bg-white px-4 py-2 text-sm font-semibold transition hover:border-[var(--al-color-lime-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-strong)]"
        >
          {copied ? "Link copied" : "Copy share link"}
        </button>
      </section>
    </article>
  );
}
