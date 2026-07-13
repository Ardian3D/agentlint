const DEFAULT_ITEMS = [
  "Deterministic scoring",
  "Passive audit only",
  "Public targets only",
  "Non-destructive checks",
  "Optional AI guidance",
] as const;

export function TrustBanner({ items = DEFAULT_ITEMS }: { items?: readonly string[] }) {
  return (
    <div
      className="overflow-hidden rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-white/80 px-4 py-4 shadow-[var(--al-shadow-xs)] sm:px-6"
      role="list"
      aria-label="Product trust indicators"
    >
      <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 sm:justify-between">
        {items.map((item) => (
          <li
            key={item}
            role="listitem"
            className="flex items-center gap-2 text-sm font-medium text-[var(--al-color-charcoal-muted)]"
          >
            <span
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--al-color-lavender-soft)] text-[var(--al-color-lavender-deep)]"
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
          </li>
        ))}
      </ul>
    </div>
  );
}
