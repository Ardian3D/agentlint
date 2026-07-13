export type ProgressStep = {
  key: string;
  label: string;
};

export function ProgressStepper({
  steps,
  activeIndex,
}: {
  steps: readonly ProgressStep[];
  activeIndex: number;
}) {
  return (
    <ol
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:gap-2"
      aria-label="Audit progress steps"
    >
      {steps.map((step, index) => {
        const done = index < activeIndex;
        const current = index === activeIndex;
        return (
          <li
            key={step.key}
            className={`flex items-center gap-2.5 rounded-[var(--al-radius-md)] border px-3 py-2.5 text-sm sm:min-w-0 sm:flex-1 ${
              current
                ? "border-[rgba(183,229,50,0.55)] bg-[rgba(183,229,50,0.14)]"
                : done
                  ? "border-[var(--al-color-border)] bg-[var(--al-color-surface)]"
                  : "border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] opacity-70"
            }`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                current
                  ? "bg-[var(--al-color-lime)] text-[var(--al-color-lime-dark)]"
                  : done
                    ? "bg-[var(--al-color-charcoal)] text-white"
                    : "bg-white text-[var(--al-color-charcoal-muted)]"
              }`}
              aria-hidden="true"
            >
              {done && !current ? "✓" : index + 1}
            </span>
            <span
              className={`min-w-0 leading-snug ${
                current
                  ? "font-semibold text-[var(--al-color-charcoal)]"
                  : "text-[var(--al-color-charcoal-muted)]"
              }`}
            >
              {step.label}
              {current ? (
                <span className="ml-1.5 text-xs font-medium text-[var(--al-color-lime-dark)]">
                  in progress
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
