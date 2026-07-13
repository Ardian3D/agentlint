import Link from "next/link";
import Image from "next/image";

export function SiteFooter() {
  return (
    <footer className="border-t border-[var(--al-color-border)] bg-white/60">
      <div className="al-container py-12 sm:py-14">
        <div className="grid gap-10 sm:grid-cols-[1.4fr_1fr]">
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
              <span className="text-sm font-semibold tracking-tight">AgentLint</span>
            </div>
            <p className="max-w-md text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
              Passive public readiness audits for agents, MCP services, and APIs. Deterministic
              scoring, actionable findings, and optional AI guidance — without destructive testing.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 text-sm">
            <div>
              <p className="font-semibold text-[var(--al-color-charcoal)]">Product</p>
              <ul className="mt-3 space-y-2 text-[var(--al-color-charcoal-muted)]">
                <li>
                  <Link href="/audit" className="hover:text-[var(--al-color-charcoal)]">
                    Audit an API
                  </Link>
                </li>
                <li>
                  <Link href="/#how-it-works" className="hover:text-[var(--al-color-charcoal)]">
                    How it works
                  </Link>
                </li>
                <li>
                  <Link href="/#what-we-check" className="hover:text-[var(--al-color-charcoal)]">
                    What we check
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-[var(--al-color-charcoal)]">Trust</p>
              <ul className="mt-3 space-y-2 text-[var(--al-color-charcoal-muted)]">
                <li>
                  <Link href="/#safety" className="hover:text-[var(--al-color-charcoal)]">
                    Safety
                  </Link>
                </li>
                <li>
                  <Link href="/#limitations" className="hover:text-[var(--al-color-charcoal)]">
                    Limitations
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <div className="mt-10 border-t border-[var(--al-color-border)] pt-6 text-xs leading-5 text-[var(--al-color-charcoal-soft)]">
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
