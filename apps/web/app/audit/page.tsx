import type { Metadata } from "next";
import { PageShell } from "../../components/page-shell";
import { AuditForm } from "../../components/audit-form";
import { Badge } from "../../components/ui/badge";
import { AnimatedOrbs } from "../../components/motion/animated-orbs";
import { Reveal, Stagger, StaggerItem } from "../../components/motion/reveal";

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
      <div className="relative overflow-hidden">
        <AnimatedOrbs className="opacity-90" />
        <div className="al-container-md relative z-[1] py-14 sm:py-20">
          <Reveal className="mx-auto max-w-2xl space-y-4 text-center sm:text-left">
            <Badge variant="lavender">Passive public audit</Badge>
            <h1
              className="al-display text-[var(--al-color-charcoal)]"
              style={{ fontSize: "var(--al-text-h1)" }}
            >
              Run a readiness audit
            </h1>
            <p className="text-base leading-7 text-[var(--al-color-charcoal-muted)] sm:text-lg">
              Provide a public HTTP or HTTPS path-only endpoint. AgentLint validates the target,
              runs bounded passive checks, and returns a shareable unlisted report.
            </p>
          </Reveal>

          <Reveal delay={0.08} className="mx-auto mt-10 max-w-2xl">
            <AuditForm />
          </Reveal>

          <Stagger className="mx-auto mt-8 grid max-w-2xl gap-3 sm:grid-cols-2" as="ul">
            {HELPERS.map((item) => (
              <StaggerItem key={item.title} as="li">
                <div className="al-card rounded-[var(--al-radius-xl)] px-4 py-4 transition duration-300 hover:-translate-y-1 hover:border-[rgba(124,108,240,0.3)] hover:shadow-[var(--al-shadow-md)]">
                  <p className="font-[family-name:var(--al-font-display)] text-sm font-bold text-[var(--al-color-charcoal)]">
                    {item.title}
                  </p>
                  <p className="mt-1.5 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
                    {item.body}
                  </p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </div>
    </PageShell>
  );
}
