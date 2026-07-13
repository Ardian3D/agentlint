import Link from "next/link";
import Image from "next/image";

export function SiteFooter() {
  return (
    <footer className="relative mt-auto overflow-hidden border-t border-[var(--al-color-border)] bg-[linear-gradient(180deg,rgba(255,255,255,0.4)_0%,rgba(246,245,248,0.95)_100%)]">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(124,108,240,0.5)] to-transparent"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -top-24 left-1/2 h-48 w-[40rem] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(124,108,240,0.1),transparent_70%)] blur-2xl"
        aria-hidden="true"
      />
      <div className="al-container relative py-14 sm:py-16">
        <div className="grid gap-12 sm:grid-cols-[1.5fr_1fr]">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Image
                src="/brand/agentlint-logo-mark.png"
                alt=""
                width={32}
                height={32}
                className="h-8 w-8"
                aria-hidden="true"
              />
              <span className="font-[family-name:var(--al-font-display)] text-sm font-bold tracking-tight">
                AgentLint
              </span>
            </div>
            <p className="max-w-md text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
              Passive public readiness audits for agents, MCP services, and APIs. Deterministic
              scoring, actionable findings, and optional AI guidance — without destructive testing.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 text-sm">
            <div>
              <p className="font-[family-name:var(--al-font-display)] font-bold text-[var(--al-color-charcoal)]">
                Product
              </p>
              <ul className="mt-3 space-y-2.5 text-[var(--al-color-charcoal-muted)]">
                <li>
                  <Link
                    href="/audit"
                    className="transition-colors hover:text-[var(--al-color-charcoal)]"
                  >
                    Audit an API
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#how-it-works"
                    className="transition-colors hover:text-[var(--al-color-charcoal)]"
                  >
                    How it works
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#what-we-check"
                    className="transition-colors hover:text-[var(--al-color-charcoal)]"
                  >
                    What we check
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="font-[family-name:var(--al-font-display)] font-bold text-[var(--al-color-charcoal)]">
                Trust
              </p>
              <ul className="mt-3 space-y-2.5 text-[var(--al-color-charcoal-muted)]">
                <li>
                  <Link
                    href="/#safety"
                    className="transition-colors hover:text-[var(--al-color-charcoal)]"
                  >
                    Safety
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#limitations"
                    className="transition-colors hover:text-[var(--al-color-charcoal)]"
                  >
                    Limitations
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <div className="mt-12 border-t border-[var(--al-color-border)] pt-6 text-xs leading-5 text-[var(--al-color-charcoal-soft)]">
          <p>
            AgentLint is a readiness, reliability, and integration-quality scanner. It is not a
            penetration test, formal security certification, or continuous monitoring service. Only
            public targets you are authorized to test should be submitted. Response bodies are not
            persisted.
          </p>
          <p className="mt-3">© {new Date().getFullYear()} AgentLint.</p>
        </div>
      </div>
    </footer>
  );
}
