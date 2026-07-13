export function CategoryBar({
  label,
  value,
  max = 100,
}: {
  label: string;
  value: number;
  max?: number;
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-[var(--al-color-charcoal)]">{label}</span>
        <span
          className="font-semibold tabular-nums text-[var(--al-color-charcoal)]"
          aria-label={`${label} ${value}`}
        >
          {value}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-[var(--al-color-surface-muted)]"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={`${label} score`}
      >
        <div
          className="h-full rounded-full bg-[var(--al-color-lime)] transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
