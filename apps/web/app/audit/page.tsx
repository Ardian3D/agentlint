import type { Metadata } from "next";
import { PageShell } from "../../components/page-shell";
import { AuditForm } from "../../components/audit-form";
import { Badge } from "../../components/ui/badge";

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
      <div className="al-container-md py-12 sm:py-16">
        <div className="mx-auto max-w-2xl space-y-3 text-center sm:text-left">
          <Badge variant="lavender">Passive public audit</Badge>
          <h1
            className="font-semibold tracking-tight text-[var(--al-color-charcoal)]"
            style={{
              fontSize: "var(--al-text-h1)",
              lineHeight: "var(--al-leading-tight)",
              letterSpacing: "var(--al-tracking-tight)",
            }}
          >
            Run a readiness audit
          </h1>
          <p className="text-base leading-7 text-[var(--al-color-charcoal-muted)]">
            Provide a public HTTP or HTTPS path-only endpoint. AgentLint validates the target, runs
            bounded passive checks, and returns a shareable unlisted report.
          </p>
        </div>

        <div className="mx-auto mt-8 max-w-2xl">
          <AuditForm />
        </div>

        <ul className="mx-auto mt-8 grid max-w-2xl gap-3 sm:grid-cols-2">
          {HELPERS.map((item) => (
            <li
              key={item.title}
              className="rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-white/80 px-4 py-3"
            >
              <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">{item.title}</p>
              <p className="mt-1 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
                {item.body}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </PageShell>
  );
}
