import { PageShell } from "../components/page-shell";
import { AuditForm } from "../components/audit-form";
import { Badge } from "../components/ui/badge";
import { ButtonLink } from "../components/ui/buttons";
import { FeatureCard } from "../components/ui/feature-card";
import { PreviewScoreCard } from "../components/ui/score-card";
import { SectionHeading } from "../components/ui/section-heading";
import { TrustBanner } from "../components/ui/trust-banner";
import { AnimatedOrbs } from "../components/motion/animated-orbs";
import { BorderBeam } from "../components/motion/border-beam";
import { MagneticButton } from "../components/motion/magnetic-button";
import { Reveal, Stagger, StaggerItem } from "../components/motion/reveal";
import { SpotlightCard } from "../components/motion/spotlight-card";
import { TiltCard } from "../components/motion/tilt-card";
import { GradientReveal, TextReveal } from "../components/motion/text-reveal";

const CHECKS = [
  {
    title: "Reliability",
    body: "Reachability, latency consistency, and stable response behavior under passive sampling.",
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3" strokeLinecap="round" />
        <circle cx="12" cy="12" r="4" />
      </svg>
    ),
    span: false,
  },
  {
    title: "API correctness",
    body: "Status codes, content types, and response shape signals that agents and clients depend on.",
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M8 7h8M8 12h5M8 17h7" strokeLinecap="round" />
        <rect x="4" y="4" width="16" height="16" rx="3" />
      </svg>
    ),
    span: false,
  },
  {
    title: "Security hygiene",
    body: "Safe error handling patterns and secret-leakage signals from public responses — without destructive probing.",
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" strokeLinejoin="round" />
      </svg>
    ),
    span: true,
  },
  {
    title: "Agent usability",
    body: "Machine-readable clarity and integration cues for agent and MCP callers.",
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <circle cx="12" cy="8" r="3" />
        <path d="M5 19c1.5-3 4-4.5 7-4.5S17.5 16 19 19" strokeLinecap="round" />
      </svg>
    ),
    span: false,
  },
  {
    title: "Marketplace readiness",
    body: "Listing and integration readiness signals for public agent and API surfaces.",
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="M4 10l8-6 8 6v8a2 2 0 01-2 2H6a2 2 0 01-2-2v-8z" strokeLinejoin="round" />
        <path d="M10 20v-6h4v6" strokeLinecap="round" />
      </svg>
    ),
    span: false,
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

const STATS = [
  { label: "Readiness dimensions", value: "5" },
  { label: "Scoring model", value: "Deterministic" },
  { label: "AI guidance", value: "Optional" },
  { label: "Target policy", value: "Public only" },
] as const;

export default function HomePage() {
  return (
    <PageShell>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <AnimatedOrbs />
        <div className="al-container relative z-[1] pb-16 pt-16 sm:pb-24 sm:pt-20 lg:pb-28 lg:pt-24">
          <div className="grid items-center gap-14 lg:grid-cols-[1.08fr_0.92fr] lg:gap-16">
            <div className="space-y-8">
              <Reveal>
                <Badge variant="lime">
                  <span className="al-pulse inline-block h-1.5 w-1.5 rounded-full bg-[var(--al-color-charcoal)]" />
                  Test your agent before users do
                </Badge>
              </Reveal>

              <h1
                className="al-display max-w-2xl text-[var(--al-color-charcoal)]"
                style={{ fontSize: "var(--al-text-hero)" }}
              >
                <TextReveal text="Passive readiness audits for" as="span" delay={0.05} />{" "}
                <GradientReveal delay={0.4}>agents, MCP & APIs</GradientReveal>
              </h1>

              <Reveal delay={0.15}>
                <p className="max-w-lg text-base leading-7 text-[var(--al-color-charcoal-muted)] sm:text-lg sm:leading-8">
                  AgentLint runs bounded, non-destructive checks against a public endpoint and
                  returns a deterministic readiness score, evidence-backed findings, and optional
                  advisory guidance.
                </p>
              </Reveal>

              <Reveal delay={0.22}>
                <div className="flex flex-wrap items-center gap-3">
                  <MagneticButton href="/audit" variant="primary" size="lg">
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
                  </MagneticButton>
                  <ButtonLink href="#how-it-works" variant="secondary" size="lg">
                    How it works
                  </ButtonLink>
                </div>
              </Reveal>

              <Reveal delay={0.28}>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[var(--al-color-charcoal-soft)]">
                  {["Public targets only", "No credentials", "Deterministic scoring"].map(
                    (item) => (
                      <span key={item} className="inline-flex items-center gap-2">
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-[var(--al-color-lavender-deep)]"
                          aria-hidden="true"
                        />
                        {item}
                      </span>
                    ),
                  )}
                </div>
              </Reveal>
            </div>

            <Reveal delay={0.18}>
              <TiltCard>
                <BorderBeam>
                  <div className="al-noise relative p-5 sm:p-6">
                    <div className="relative z-[1] mb-4 flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold tracking-tight text-[var(--al-color-charcoal)]">
                          Start a free preview audit
                        </h2>
                        <p className="mt-1 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
                          Public path-only URL. Credentials, query params, and private networks
                          rejected.
                        </p>
                      </div>
                      <Badge variant="lavender">Live</Badge>
                    </div>
                    <div className="relative z-[1]">
                      <AuditForm compact />
                    </div>
                  </div>
                </BorderBeam>
              </TiltCard>
            </Reveal>
          </div>

          {/* Stat strip */}
          <Stagger className="mt-16 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STATS.map((stat) => (
              <StaggerItem key={stat.label}>
                <div className="group relative overflow-hidden rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-white/70 px-4 py-5 text-center shadow-[var(--al-shadow-xs)] backdrop-blur-md transition duration-300 hover:-translate-y-1 hover:border-[rgba(124,108,240,0.35)] hover:shadow-[var(--al-shadow-md)] sm:px-5">
                  <div
                    className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                    style={{
                      background:
                        "radial-gradient(circle at 50% 0%, rgba(124,108,240,0.12), transparent 70%)",
                    }}
                    aria-hidden="true"
                  />
                  <p className="relative text-base font-bold tracking-tight text-[var(--al-color-charcoal)] sm:text-lg">
                    {stat.value}
                  </p>
                  <p className="relative mt-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--al-color-charcoal-soft)]">
                    {stat.label}
                  </p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* Trust marquee */}
      <section className="pb-6 pt-2" aria-label="Trust indicators">
        <TrustBanner />
      </section>

      {/* How it works */}
      <section id="how-it-works" className="al-container py-20 sm:py-28">
        <Reveal>
          <SectionHeading
            label="Process"
            title="How it works"
            description="Three clear steps from public URL to shareable readiness report."
          />
        </Reveal>
        <Stagger className="mt-14 grid gap-5 sm:grid-cols-3" as="ol">
          {[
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
          ].map((item) => (
            <StaggerItem key={item.step} as="li">
              <FeatureCard step={item.step} title={item.title} body={item.body} />
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* What we check — bento */}
      <section id="what-we-check" className="relative border-y border-[var(--al-color-border)]">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_0%,rgba(124,108,240,0.08),transparent_65%)]"
          aria-hidden="true"
        />
        <div className="al-container relative py-20 sm:py-28">
          <Reveal>
            <SectionHeading
              label="Coverage"
              title="What AgentLint checks"
              description="Five readiness dimensions designed for agents, MCP services, and public APIs."
            />
          </Reveal>
          <Stagger className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" as="ul">
            {CHECKS.map((item) => (
              <StaggerItem
                key={item.title}
                as="li"
                className={item.span ? "sm:col-span-2 lg:col-span-1" : ""}
              >
                <SpotlightCard className="h-full p-6 transition duration-300 hover:-translate-y-1.5 sm:p-7">
                  <div
                    className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--al-color-lavender-soft)] to-white text-[var(--al-color-lavender-deep)] shadow-[var(--al-shadow-sm)] ring-1 ring-[rgba(124,108,240,0.12)]"
                    aria-hidden="true"
                  >
                    {item.icon}
                  </div>
                  <h3 className="font-[family-name:var(--al-font-display)] text-[1.1rem] font-bold tracking-tight text-[var(--al-color-charcoal)]">
                    {item.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                    {item.body}
                  </p>
                </SpotlightCard>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* Report preview */}
      <section id="report-preview" className="al-container py-20 sm:py-28">
        <div className="grid items-center gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <Reveal>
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
            <div className="mt-9 flex flex-wrap gap-3">
              <MagneticButton href="/audit" variant="accent" size="lg">
                Run your first audit
              </MagneticButton>
              <ButtonLink href="#safety" variant="secondary" size="lg">
                Safety & limits
              </ButtonLink>
            </div>
          </Reveal>
          <Reveal delay={0.1}>
            <TiltCard maxTilt={6}>
              <PreviewScoreCard />
            </TiltCard>
          </Reveal>
        </div>
      </section>

      {/* Safety + limitations */}
      <section
        id="safety"
        className="relative border-y border-[var(--al-color-border)] bg-white/50"
      >
        <div className="al-container py-20 sm:py-28">
          <div className="grid gap-14 lg:grid-cols-2 lg:gap-16">
            <Reveal>
              <SectionHeading
                label="Trust"
                title="Safety by default"
                description="Built for public targets with conservative, non-destructive sampling."
              />
              <ul className="mt-9 space-y-3">
                {SAFETY.map((item) => (
                  <li key={item}>
                    <SpotlightCard className="px-4 py-3.5">
                      <div className="flex gap-3 text-sm leading-6 text-[var(--al-color-charcoal)]">
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gradient-to-br from-[var(--al-color-lavender-deep)] to-[var(--al-color-lilac)] shadow-[0_0_8px_rgba(124,108,240,0.45)]"
                          aria-hidden="true"
                        />
                        {item}
                      </div>
                    </SpotlightCard>
                  </li>
                ))}
              </ul>
            </Reveal>
            <Reveal delay={0.08}>
              <div id="limitations">
                <SectionHeading
                  label="Honesty"
                  title="Clear limitations"
                  description="AgentLint is a readiness scanner — not a full security engagement."
                />
                <ul className="mt-9 space-y-3">
                  {LIMITATIONS.map((item) => (
                    <li key={item}>
                      <div className="flex gap-3 rounded-[var(--al-radius-lg)] border border-[var(--al-color-border)] bg-white/80 px-4 py-3.5 text-sm leading-6 text-[var(--al-color-charcoal-muted)] shadow-[var(--al-shadow-xs)] backdrop-blur-sm transition hover:border-[var(--al-color-border-strong)]">
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-charcoal-soft)]"
                          aria-hidden="true"
                        />
                        {item}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="al-container py-20 sm:py-28">
        <Reveal>
          <div className="al-card-glass al-border-glow al-noise relative overflow-hidden px-6 py-16 text-center sm:px-16 sm:py-20">
            <div
              className="pointer-events-none absolute inset-0"
              aria-hidden="true"
              style={{
                background:
                  "radial-gradient(ellipse 70% 90% at 50% -10%, rgba(124,108,240,0.28), transparent 65%), radial-gradient(ellipse 40% 50% at 90% 100%, rgba(200,255,61,0.14), transparent 60%)",
              }}
            />
            <div className="relative z-[1]">
              <Badge variant="lavender">Ready when you are</Badge>
              <h2 className="al-display mx-auto mt-6 max-w-2xl text-[clamp(1.85rem,4vw,3rem)]">
                Ready to audit a public endpoint?
              </h2>
              <p className="mx-auto mt-5 max-w-lg text-base leading-7 text-[var(--al-color-charcoal-muted)]">
                Run a passive readiness audit and get a deterministic score, findings, and optional
                AI guidance you can share with your team.
              </p>
              <div className="mt-10 flex flex-wrap justify-center gap-3">
                <MagneticButton href="/audit" variant="accent" size="lg">
                  Get your readiness score
                </MagneticButton>
                <ButtonLink href="#how-it-works" variant="secondary" size="lg">
                  See how it works
                </ButtonLink>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </PageShell>
  );
}
