import Link from "next/link";
import Image from "next/image";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-[var(--al-color-border)] bg-[var(--al-color-surface)]">
      <div className="al-container py-8 sm:py-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-sm space-y-3">
            <div className="flex items-center gap-2">
              <Image
                src="/brand/agentlint-logo-mark.png"
                alt=""
                width={28}
                height={28}
                className="h-7 w-7"
                aria-hidden="true"
              />
              <span className="font-[family-name:var(--al-font-display)] text-sm font-bold tracking-tight">
                AgentLint
              </span>
            </div>
            <p className="text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
              Passive public readiness audits for agents, MCP services, and APIs.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-10 gap-y-4 text-sm">
            <div>
              <p className="font-semibold text-[var(--al-color-charcoal)]">Product</p>
              <ul className="mt-2 space-y-2 text-[var(--al-color-charcoal-muted)]">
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
              <ul className="mt-2 space-y-2 text-[var(--al-color-charcoal-muted)]">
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
        <div className="mt-8 border-t border-[var(--al-color-border)] pt-5 text-xs leading-5 text-[var(--al-color-charcoal-soft)]">
          <p>
            AgentLint is a readiness scanner — not a penetration test or continuous monitoring
            service. Only public targets you are authorized to test should be submitted.
          </p>
          <p className="mt-2">© {new Date().getFullYear()} AgentLint.</p>
        </div>
      </div>
    </footer>
  );
}
