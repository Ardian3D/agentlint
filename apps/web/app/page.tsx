import Link from "next/link";
import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";
import { AuditForm } from "../components/audit-form";

export default function HomePage() {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-6 py-10 sm:px-8"
    >
      <SiteHeader />

      <section className="mt-14 grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <div className="space-y-6">
          <p className="inline-flex rounded-full bg-[rgba(184,255,44,0.18)] px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal)]">
            Test your agent before users do
          </p>
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-5xl">
            Passive readiness audits for agents, MCP services, and APIs
          </h1>
          <p className="max-w-2xl text-base leading-7 text-[var(--al-color-charcoal-muted)] sm:text-lg">
            AgentLint runs bounded, non-destructive checks against a public endpoint and returns a
            deterministic readiness score, evidence-backed findings, and optional advisory guidance.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/audit"
              className="inline-flex items-center justify-center rounded-[12px] bg-[var(--al-color-charcoal)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-strong)]"
            >
              Audit a public URL
            </Link>
            <a
              href="#how-it-works"
              className="inline-flex items-center justify-center rounded-[12px] border border-[var(--al-color-border)] bg-white px-5 py-3 text-sm font-semibold transition hover:border-[var(--al-color-lime-strong)]"
            >
              How it works
            </a>
          </div>
        </div>

        <div className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
          <h2 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal-muted)]">
            Start a free preview audit
          </h2>
          <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
            Submit a public path-only URL. Credentials, query parameters, and private networks are
            rejected.
          </p>
          <div className="mt-5">
            <AuditForm compact />
          </div>
        </div>
      </section>

      <section id="how-it-works" className="mt-20">
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
          {[
            {
              step: "1",
              title: "Submit a public URL",
              body: "Provide an HTTP or HTTPS agent, MCP, or API endpoint you are authorized to audit.",
            },
            {
              step: "2",
              title: "Deterministic checks run",
              body: "AgentLint performs bounded passive samples: reachability, correctness, hygiene, and readiness signals.",
            },
            {
              step: "3",
              title: "Read the report",
              body: "Receive a score, grade, findings, limitations, and optional AI advisory guidance.",
            },
          ].map((item) => (
            <li
              key={item.step}
              className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-5 shadow-[var(--al-shadow-sm)]"
            >
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal-muted)]">
                Step {item.step}
              </p>
              <h3 className="mt-2 text-base font-semibold">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                {item.body}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-20">
        <h2 className="text-2xl font-semibold tracking-tight">What is checked</h2>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {[
            "Reliability — reachability, latency, and consistency",
            "API correctness — status codes, content types, and response shape",
            "Security hygiene — safe error handling and secret leakage signals",
            "Agent usability — machine-readable clarity for agent callers",
            "Marketplace readiness — listing and integration readiness signals",
          ].map((item) => (
            <li
              key={item}
              className="flex gap-3 rounded-[12px] border border-[var(--al-color-border)] bg-white px-4 py-3 text-sm leading-6"
            >
              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-lime-strong)]" />
              {item}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-20 grid gap-6 lg:grid-cols-2">
        <div className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
          <h2 className="text-xl font-semibold">Safety by default</h2>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
            <li>Public targets only — private and reserved networks are rejected.</li>
            <li>No destructive testing and no credential submission.</li>
            <li>Response bodies are not persisted in reports.</li>
            <li>Sensitive query strings are stripped from stored display URLs.</li>
          </ul>
        </div>
        <div className="rounded-[16px] border border-[var(--al-color-border)] bg-[var(--al-color-charcoal)] p-6 text-white shadow-[var(--al-shadow-sm)]">
          <h2 className="text-xl font-semibold">Example report preview</h2>
          <p className="mt-2 text-sm text-white/70">
            Illustrative layout — live scores come from deterministic checks.
          </p>
          <div className="mt-5 grid grid-cols-[1fr_auto] items-center gap-4 rounded-[12px] bg-white/10 p-4">
            <div>
              <p className="text-sm font-medium">api.example.com</p>
              <p className="mt-1 text-xs text-white/60">Deterministic score · score-v1</p>
            </div>
            <div className="text-right">
              <p className="text-3xl font-semibold tabular-nums">82</p>
              <p className="text-sm">Grade B</p>
            </div>
          </div>
          <ul className="mt-4 space-y-2 text-sm text-white/80">
            <li>Findings grouped by severity with safe evidence metadata</li>
            <li>Limitations and trust statement always visible</li>
            <li>Optional AI guidance labeled advisory / non-scoring</li>
          </ul>
        </div>
      </section>

      <section className="mt-20 rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
        <h2 className="text-xl font-semibold">Limitations and trust</h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
          AgentLint is a readiness, reliability, and integration-quality scanner. It does not
          replace penetration testing, formal security audits, or continuous uptime monitoring.
          Scores reflect a bounded passive sample of a public endpoint at a point in time.
        </p>
        <Link
          href="/audit"
          className="mt-6 inline-flex items-center justify-center rounded-[12px] bg-[var(--al-color-lime)] px-5 py-3 text-sm font-semibold text-[var(--al-color-charcoal)] transition hover:bg-[var(--al-color-lime-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-charcoal)]"
        >
          Run your first audit
        </Link>
      </section>

      <div className="mt-16">
        <SiteFooter />
      </div>
    </main>
  );
}
