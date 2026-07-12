import Image from "next/image";
import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="flex items-center justify-between gap-4">
      <Link
        href="/"
        className="flex items-center gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-strong)]"
      >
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
          <p className="text-xs text-[var(--al-color-charcoal-muted)]">Agent readiness platform</p>
        </div>
      </Link>
      <nav className="flex items-center gap-3 text-sm" aria-label="Primary">
        <Link
          href="/audit"
          className="rounded-[12px] bg-[var(--al-color-charcoal)] px-4 py-2 font-semibold text-white transition hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-strong)]"
        >
          Run audit
        </Link>
      </nav>
    </header>
  );
}
