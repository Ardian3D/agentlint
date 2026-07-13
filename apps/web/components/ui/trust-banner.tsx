import { Marquee } from "../motion/marquee";

const DEFAULT_ITEMS = [
  "Deterministic scoring",
  "Passive audit only",
  "Public targets only",
  "Non-destructive checks",
  "Optional AI guidance",
  "Shareable unlisted reports",
] as const;

function Chip({ item }: { item: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 rounded-full border border-[var(--al-color-border)] bg-white/85 px-4 py-2.5 text-sm font-medium text-[var(--al-color-charcoal-muted)] shadow-[var(--al-shadow-xs)] backdrop-blur-md transition hover:border-[rgba(124,108,240,0.35)] hover:text-[var(--al-color-charcoal)]">
      <span
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--al-color-lavender-soft)] to-white text-[var(--al-color-lavender-deep)] ring-1 ring-[rgba(124,108,240,0.15)]"
        aria-hidden="true"
      >
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
          <path
            d="M2.5 6.2L4.8 8.5L9.5 3.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {item}
    </span>
  );
}

export function TrustBanner({ items = DEFAULT_ITEMS }: { items?: readonly string[] }) {
  return (
    <div role="list" aria-label="Product trust indicators" className="py-2">
      <Marquee speed={40}>
        {items.map((item) => (
          <span key={item} role="listitem">
            <Chip item={item} />
          </span>
        ))}
      </Marquee>
    </div>
  );
}
