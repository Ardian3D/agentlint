import { PageShell } from "../components/page-shell";
import { AuditForm } from "../components/audit-form";
import { Badge } from "../components/ui/badge";
import { ButtonLink } from "../components/ui/buttons";
import { FeatureCard } from "../components/ui/feature-card";
import { PreviewScoreCard } from "../components/ui/score-card";
import { SectionHeading } from "../components/ui/section-heading";
import { TrustBanner } from "../components/ui/trust-banner";

const CHECKS = [
  {
    title: "Reliability",
    body: "Reachability, latency consistency, and stable response behavior under passive sampling.",
  },
  {
    title: "API correctness",
    body: "Status codes, content types, and response shape signals that agents and clients depend on.",
  },
  {
    title: "Security hygiene",
    body: "Safe error handling patterns and secret-leakage signals from public responses.",
  },
  {
    title: "Agent usability",
    body: "Machine-readable clarity and integration cues for agent and MCP callers.",
  },
  {
    title: "Marketplace readiness",
    body: "Listing and integration readiness signals for public agent and API surfaces.",
  },
] as const;

const SAFETY = [
  "Passive public audit only — no write, mutate, or exploit attempts.",
  "No credentials required or accepted.",
  "Private, local, and reserved network targets are rejected.",
  "Raw response bodies are not persisted in reports.",
  "Sensitive query strings are stripped from stored display URLs.",
] as const;

const LIMITATIONS = [
  "Limited sampling of a public endpoint at a point in time.",
  "No authenticated or session-based testing.",
  "Not continuous monitoring or uptime SLAs.",
  "Not a replacement for a full security assessment or penetration test.",
] as const;

export default function HomePage() {
  return (
    <PageShell>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="al-hero-glow" aria-hidden="true" />
        <div className="al-container relative z-[1] py-14 sm:py-18 lg:py-22">
          <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
            <div className="al-animate-in space-y-6">
              <Badge variant="lime">Test your agent before users do</Badge>
              <h1
                className="max-w-xl font-semibold tracking-tight text-[var(--al-color-charcoal)]"
                style={{
                  fontSize: "var(--al-text-hero)",
                  lineHeight: "var(--al-leading-tight)",
                  letterSpacing: "var(--al-tracking-tight)",
                }}
              >
                Passive readiness audits for agents, MCP services, and APIs
              </h1>
              <p className="max-w-lg text-base leading-7 text-[var(--al-color-charcoal-muted)] sm:text-lg">
                AgentLint runs bounded, non-destructive checks against a public endpoint and returns
                a deterministic readiness score, evidence-backed findings, and optional advisory
                guidance.
              </p>
              <div className="flex flex-wrap gap-3">
                <ButtonLink href="/audit" variant="primary" size="lg">
                  Audit an API
                </ButtonLink>
                <ButtonLink href="#how-it-works" variant="secondary" size="lg">
                  How it works
                </ButtonLink>
              </div>
              <p className="text-sm text-[var(--al-color-charcoal-soft)]">
                Public targets only · No credentials · Deterministic scoring
              </p>
            </div>

            <div className="al-animate-in space-y-4" style={{ animationDelay: "80ms" }}>
              <div className="al-card-soft p-5 sm:p-6">
                <h2 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal-muted)]">
                  Start a free preview audit
                </h2>
                <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                  Submit a public path-only URL. Credentials, query parameters, and private networks
                  are rejected.
                </p>
                <div className="mt-5">
                  <AuditForm compact />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trust indicators */}
      <section className="al-container pb-6" aria-label="Trust indicators">
        <TrustBanner />
      </section>

      {/* How it works */}
      <section id="how-it-works" className="al-container py-16 sm:py-20">
        <SectionHeading
          label="Process"
          title="How it works"
          description="Three clear steps from public URL to shareable readiness report."
        />
        <ol className="mt-10 grid gap-4 sm:grid-cols-3">
          <li>
            <FeatureCard
              step={1}
              title="Submit a public URL"
              body="Provide an HTTP or HTTPS agent, MCP, or API endpoint you are authorized to audit."
            />
          </li>
          <li>
            <FeatureCard
              step={2}
              title="Deterministic checks run"
              body="AgentLint performs bounded passive samples: reachability, correctness, hygiene, and readiness signals."
            />
          </li>
          <li>
            <FeatureCard
              step={3}
              title="Review score and findings"
              body="Receive a score, grade, findings, limitations, and optional AI advisory guidance."
            />
          </li>
        </ol>
      </section>

      {/* What we check */}
      <section id="what-we-check" className="border-y border-[var(--al-color-border)] bg-white/50">
        <div className="al-container py-16 sm:py-20">
          <SectionHeading
            label="Coverage"
            title="What AgentLint checks"
            description="Five readiness dimensions designed for agents, MCP services, and public APIs."
          />
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CHECKS.map((item) => (
              <li key={item.title}>
                <FeatureCard title={item.title} body={item.body} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Report preview */}
      <section id="report-preview" className="al-container py-16 sm:py-20">
        <div className="grid items-start gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14">
          <SectionHeading
            label="Output"
            title="A report you can act on"
            description={
              <>
                Score and grade first. Then category breakdown, severity-grouped findings, honest
                limitations, and optional AI advisory — clearly separated so it never looks like the
                score.
              </>
            }
          />
          <PreviewScoreCard />
        </div>
      </section>

      {/* Safety */}
      <section id="safety" className="border-y border-[var(--al-color-border)] bg-white/50">
        <div className="al-container py-16 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-2 lg:gap-14">
            <div>
              <SectionHeading
                label="Trust"
                title="Safety by default"
                description="Built for public targets with conservative, non-destructive sampling."
              />
              <ul className="mt-8 space-y-3">
                {SAFETY.map((item) => (
                  <li
                    key={item}
                    className="flex gap-3 rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-white px-4 py-3 text-sm leading-6 text-[var(--al-color-charcoal)]"
                  >
                    <span
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-lavender-deep)]"
                      aria-hidden="true"
                    />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div id="limitations">
              <SectionHeading
                label="Honesty"
                title="Clear limitations"
                description="AgentLint is a readiness scanner — not a full security engagement."
              />
              <ul className="mt-8 space-y-3">
                {LIMITATIONS.map((item) => (
                  <li
                    key={item}
                    className="flex gap-3 rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-white px-4 py-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]"
                  >
                    <span
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-charcoal-soft)]"
                      aria-hidden="true"
                    />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="al-container py-16 sm:py-20">
        <div className="al-card-soft relative overflow-hidden px-6 py-12 text-center sm:px-12 sm:py-14">
          <div
            className="pointer-events-none absolute inset-0 opacity-70"
            aria-hidden="true"
            style={{
              background:
                "radial-gradient(ellipse 60% 80% at 50% 0%, rgba(196,181,253,0.2), transparent 70%)",
            }}
          />
          <div className="relative z-[1]">
            <h2 className="al-section-title">Ready to audit a public endpoint?</h2>
            <p className="mx-auto mt-3 max-w-lg text-base leading-7 text-[var(--al-color-charcoal-muted)]">
              Run a passive readiness audit and get a deterministic score, findings, and optional AI
              guidance you can share with your team.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <ButtonLink href="/audit" variant="accent" size="lg">
                Run your first audit
              </ButtonLink>
              <ButtonLink href="#how-it-works" variant="secondary" size="lg">
                See how it works
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
