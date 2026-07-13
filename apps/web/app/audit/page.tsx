import type { Metadata } from "next";
import { SiteFooter } from "../../components/site-footer";
import { SiteHeader } from "../../components/site-header";
import { AuditForm } from "../../components/audit-form";

export const metadata: Metadata = {
  title: "Run an audit",
  description: "Submit a public agent or API URL for a passive AgentLint readiness audit.",
  robots: { index: true, follow: true },
};

export default function AuditPage() {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-6 py-10 sm:px-8"
    >
      <SiteHeader />
      <section className="mt-12 space-y-4">
        <h1 className="text-3xl font-semibold tracking-tight">Run a readiness audit</h1>
        <p className="text-base leading-7 text-[var(--al-color-charcoal-muted)]">
          Provide a public HTTP or HTTPS path-only endpoint (no credentials, query strings, or
          fragments). AgentLint validates the target server-side, runs bounded passive checks, and
          returns a shareable unlisted report.
        </p>
        <AuditForm />
      </section>
      <div className="mt-16">
        <SiteFooter />
      </div>
    </main>
  );
}
