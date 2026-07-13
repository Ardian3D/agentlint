import { PageShell } from "../components/page-shell";
import { Badge } from "../components/ui/badge";
import { ButtonLink } from "../components/ui/buttons";
import { ReportPreview } from "../components/ui/report-preview";
import { SectionHeading } from "../components/ui/section-heading";

const CHECKS = [
  {
    title: "Reliability",
    body: "Reachability, latency consistency, and stable response behavior under passive sampling.",
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3" strokeLinecap="round" />
        <circle cx="12" cy="12" r="4" />
      </svg>
    ),
  },
  {
    title: "API correctness",
    body: "Status codes, content types, and response shape signals that agents and clients depend on.",
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M8 7h8M8 12h5M8 17h7" strokeLinecap="round" />
        <rect x="4" y="4" width="16" height="16" rx="3" />
      </svg>
    ),
  },
  {
    title: "Security hygiene",
    body: "Safe error handling patterns and secret-leakage signals from public responses — without destructive probing.",
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    title: "Agent usability",
    body: "Machine-readable clarity and integration cues for agent and MCP callers.",
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <circle cx="12" cy="8" r="3" />
        <path d="M5 19c1.5-3 4-4.5 7-4.5S17.5 16 19 19" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: "Marketplace readiness",
    body: "Listing and integration readiness signals for public agent and API surfaces.",
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M4 10l8-6 8 6v8a2 2 0 01-2 2H6a2 2 0 01-2-2v-8z" strokeLinejoin="round" />
        <path d="M10 20v-6h4v6" strokeLinecap="round" />
      </svg>
    ),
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

const TRUST_ROW = [
  "Public targets only",
  "No credentials",
  "Deterministic scoring",
  "Optional AI guidance",
] as const;

const STEPS = [
  {
    step: 1,
    title: "Submit a public URL",
    body: "Provide an HTTP or HTTPS agent, MCP, or API endpoint you are authorized to audit.",
  },
  {
    step: 2,
    title: "Deterministic checks run",
    body: "AgentLint performs bounded passive samples: reachability, correctness, hygiene, and readiness signals.",
  },
  {
    step: 3,
    title: "Review score and findings",
    body: "Receive a score, grade, findings, limitations, and optional AI advisory guidance.",
  },
] as const;

export default function HomePage() {
  return (
    <PageShell>
      {/* Hero — first fold matches landing-desktop / landing-mobile reference panels */}
      <section className="border-b border-[var(--al-color-border)]">
        <div className="al-container pb-12 pt-10 sm:pb-14 sm:pt-12 lg:pb-16 lg:pt-14">
          <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
            <div className="space-y-6">
              <Badge variant="lime">Passive public readiness audits</Badge>

              <h1
                className="al-display max-w-xl text-[var(--al-color-charcoal)]"
                style={{ fontSize: "var(--al-text-hero)" }}
              >
                Audit public APIs before agents depend on them.
              </h1>

              <p className="max-w-lg text-base leading-7 text-[var(--al-color-charcoal-muted)] sm:text-lg sm:leading-8">
                AgentLint runs bounded, non-destructive checks against a public endpoint and returns
                a deterministic readiness score, evidence-backed findings, and optional advisory
                guidance.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <ButtonLink href="/audit" variant="primary" size="lg">
                  Audit an API
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M3 8h10M9 4l4 4-4 4"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </ButtonLink>
                <ButtonLink href="#how-it-works" variant="secondary" size="lg">
                  How it works
                </ButtonLink>
              </div>

              <p className="text-sm leading-6 text-[var(--al-color-charcoal-soft)]">
                Built for public targets. No credentials. Deterministic scoring first.
              </p>
            </div>

            <div className="min-w-0">
              <ReportPreview />
            </div>
          </div>

          {/* Compact trust feature row — sits under hero, no giant blank gap */}
          <ul className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {TRUST_ROW.map((item) => (
              <li
                key={item}
                className="rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] px-4 py-3.5 text-center shadow-[var(--al-shadow-xs)]"
              >
                <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">{item}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="al-container py-14 sm:py-20">
        <SectionHeading
          label="Process"
          title="How it works"
          description="Three clear steps from public URL to shareable readiness report."
        />
        <ol className="mt-10 grid gap-4 sm:grid-cols-3">
          {STEPS.map((item) => (
            <li
              key={item.step}
              className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-5 shadow-[var(--al-shadow-xs)] sm:p-6"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[rgba(183,229,50,0.22)] text-sm font-bold text-[var(--al-color-lime-dark)]">
                {item.step}
              </span>
              <h3 className="mt-4 font-[family-name:var(--al-font-display)] text-base font-bold tracking-tight text-[var(--al-color-charcoal)]">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                {item.body}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {/* What we check */}
      <section
        id="what-we-check"
        className="border-y border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)]"
      >
        <div className="al-container py-14 sm:py-20">
          <SectionHeading
            label="Coverage"
            title="What AgentLint checks"
            description="Five readiness dimensions designed for agents, MCP services, and public APIs."
          />
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CHECKS.map((item) => (
              <li
                key={item.title}
                className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-5 sm:p-6"
              >
                <div
                  className="mb-4 flex h-10 w-10 items-center justify-center rounded-[var(--al-radius-md)] bg-[rgba(183,229,50,0.18)] text-[var(--al-color-lime-dark)]"
                  aria-hidden="true"
                >
                  {item.icon}
                </div>
                <h3 className="font-[family-name:var(--al-font-display)] text-base font-bold tracking-tight text-[var(--al-color-charcoal)]">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                  {item.body}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Example report */}
      <section id="report-preview" className="al-container py-14 sm:py-20">
        <div className="grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14">
          <div>
            <SectionHeading
              label="Output"
              title="A report you can act on"
              description={
                <>
                  Score and grade first. Then category breakdown, severity-grouped findings, honest
                  limitations, and optional AI advisory — clearly separated so it never looks like
                  the score.
                </>
              }
            />
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/audit" variant="primary" size="lg">
                Run your first audit
              </ButtonLink>
              <ButtonLink href="#safety" variant="secondary" size="lg">
                Safety & limits
              </ButtonLink>
            </div>
          </div>
          <ReportPreview />
        </div>
      </section>

      {/* Safety + limitations */}
      <section
        id="safety"
        className="border-y border-[var(--al-color-border)] bg-[var(--al-color-surface)]"
      >
        <div className="al-container py-14 sm:py-20">
          <div className="grid gap-12 lg:grid-cols-2 lg:gap-16">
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
                    className="flex gap-3 rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-4 py-3.5 text-sm leading-6 text-[var(--al-color-charcoal)]"
                  >
                    <span
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-lime)]"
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
                    className="flex gap-3 rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-4 py-3.5 text-sm leading-6 text-[var(--al-color-charcoal-muted)]"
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
      <section className="al-container py-14 sm:py-20">
        <div className="rounded-[var(--al-radius-2xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] px-6 py-12 text-center shadow-[var(--al-shadow-sm)] sm:px-12 sm:py-14">
          <Badge variant="lime">Ready when you are</Badge>
          <h2 className="al-display mx-auto mt-5 max-w-2xl text-[clamp(1.75rem,3.5vw,2.5rem)] text-[var(--al-color-charcoal)]">
            Ready to audit a public endpoint?
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-base leading-7 text-[var(--al-color-charcoal-muted)]">
            Run a passive readiness audit and get a deterministic score, findings, and optional AI
            guidance you can share with your team.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/audit" variant="primary" size="lg">
              Get your readiness score
            </ButtonLink>
            <ButtonLink href="#how-it-works" variant="secondary" size="lg">
              See how it works
            </ButtonLink>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
