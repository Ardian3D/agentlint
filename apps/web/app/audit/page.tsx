import type { Metadata } from "next";
import { PageShell } from "../../components/page-shell";
import { Badge } from "../../components/ui/badge";
import { AuditWorkspace } from "../../components/audit-workspace";

export const metadata: Metadata = {
  title: "Run an audit",
  description: "Submit a public agent or API URL for a passive AgentLint readiness audit.",
  robots: { index: true, follow: true },
};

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
            Choose free preview or paid audit on X Layer testnet. One target URL, one form — free
            path starts immediately; paid path requests an x402 challenge before the ASP audit.
          </p>
        </div>

        <AuditWorkspace />
      </div>
    </PageShell>
  );
}
