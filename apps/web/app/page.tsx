import Image from "next/image";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-6 py-10 sm:px-8">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Image
            src="/brand/agentlint-logo-mark.png"
            alt="AgentLint logo"
            width={40}
            height={40}
            priority
            className="h-10 w-10"
          />
          <div>
            <p className="text-sm font-semibold tracking-wide text-[var(--al-color-charcoal)]">
              AgentLint
            </p>
            <p className="text-xs text-[var(--al-color-charcoal-muted)]">
              Agent readiness platform
            </p>
          </div>
        </div>
        <span className="rounded-full border border-[var(--al-color-border)] bg-white px-3 py-1 text-xs font-medium text-[var(--al-color-charcoal-muted)]">
          Developer platform
        </span>
      </header>

      <section className="mt-16 grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
        <div className="space-y-6">
          <p className="inline-flex rounded-full bg-[rgba(184,255,44,0.18)] px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal)]">
            Test your agent before users do
          </p>
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-5xl">
            Readiness audits for agents, MCP services, and APIs
          </h1>
          <p className="max-w-2xl text-base leading-7 text-[var(--al-color-charcoal-muted)] sm:text-lg">
            AgentLint helps builders validate public endpoints with evidence-backed readiness
            checks before launch. Submit a service endpoint, review findings, and improve
            agent-readiness before users depend on it.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href="/api/health"
              className="inline-flex items-center justify-center rounded-[12px] bg-[var(--al-color-charcoal)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-black"
            >
              Web health
            </a>
            <a
              href="http://localhost:4000/health"
              className="inline-flex items-center justify-center rounded-[12px] border border-[var(--al-color-border)] bg-white px-5 py-3 text-sm font-semibold text-[var(--al-color-charcoal)] transition hover:border-[var(--al-color-lime-strong)]"
            >
              API health
            </a>
          </div>
        </div>

        <aside className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
          <h2 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal-muted)]">
            What AgentLint checks
          </h2>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-[var(--al-color-charcoal)]">
            <li className="flex gap-3">
              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-lime-strong)]" />
              Reachability, latency, and response consistency
            </li>
            <li className="flex gap-3">
              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-lime-strong)]" />
              Schema validity and machine-readable errors
            </li>
            <li className="flex gap-3">
              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-lime-strong)]" />
              Basic security hygiene and redacted evidence
            </li>
            <li className="flex gap-3">
              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--al-color-lavender)]" />
              Marketplace clarity and x402 readiness signals
            </li>
          </ul>
          <p className="mt-6 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
            AgentLint is a readiness scanner, not a penetration test or formal security
            certification.
          </p>
        </aside>
      </section>

      <footer className="mt-auto pt-16 text-sm text-[var(--al-color-charcoal-muted)]">
        © {new Date().getFullYear()} AgentLint. Built as a durable developer platform.
      </footer>
    </main>
  );
}
