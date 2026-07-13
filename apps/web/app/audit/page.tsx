import type { Metadata } from "next";
import { PageShell } from "../../components/page-shell";
import { AuditForm } from "../../components/audit-form";
import { Badge } from "../../components/ui/badge";
import { PaymentPanel } from "../../components/payment-panel";

export const metadata: Metadata = {
  title: "Run an audit",
  description: "Submit a public agent or API URL for a passive AgentLint readiness audit.",
  robots: { index: true, follow: true },
};

const HELPERS = [
  { title: "Public only", body: "The URL must be reachable on the public internet." },
  { title: "No credentials", body: "Do not include usernames, passwords, or tokens in the URL." },
  { title: "No query or fragment", body: "Query parameters and #fragments are rejected." },
  { title: "Paths allowed", body: "Paths such as /v1/agent or /mcp are fine." },
] as const;

export default function AuditPage() {
  return (
    <PageShell>
      <div className="al-container py-10 sm:py-14">
        <div className="mb-8 max-w-2xl space-y-3">
          <Badge variant="lime">Passive public audit</Badge>
          <h1
            className="al-display text-[var(--al-color-charcoal)]"
            style={{ fontSize: "var(--al-text-h1)" }}
          >
            Run a readiness audit
          </h1>
          <p className="text-base leading-7 text-[var(--al-color-charcoal-muted)] sm:text-lg">
            Provide a public HTTP or HTTPS path-only endpoint. AgentLint validates the target, runs
            bounded passive checks, and returns a shareable unlisted report.
          </p>
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-10">
          <AuditForm />

          <aside className="space-y-4 lg:sticky lg:top-24">
            <div className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-5 shadow-[var(--al-shadow-xs)] sm:p-6">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--al-color-charcoal)]">
                Target requirements
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                Only public path-only URLs are accepted. Private networks, credentials, query
                strings, and fragments are rejected before any sampling begins.
              </p>
              <ul className="mt-5 space-y-3">
                {HELPERS.map((item) => (
                  <li key={item.title} className="flex gap-3">
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--al-color-lime)]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
                        {item.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] p-5 sm:p-6">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--al-color-charcoal)]">
                What you get
              </h2>
              <ul className="mt-3 space-y-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                <li>Deterministic readiness score and grade</li>
                <li>Category breakdown and evidence-backed findings</li>
                <li>Honest limitations and optional AI advisory</li>
                <li>Unlisted share link with an opaque handle</li>
              </ul>
            </div>

            <PaymentPanel state="idle" />
          </aside>
        </div>
      </div>
    </PageShell>
  );
}
