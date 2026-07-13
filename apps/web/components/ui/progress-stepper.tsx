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
      className="flex flex-col gap-0 sm:flex-row sm:items-start sm:justify-between sm:gap-2"
      aria-label="Audit progress steps"
    >
      {steps.map((step, index) => {
        const done = index < activeIndex;
        const current = index === activeIndex;
        const isLast = index === steps.length - 1;

        return (
          <li
            key={step.key}
            className={`relative flex items-start gap-4 sm:min-w-0 sm:flex-1 sm:flex-col sm:items-center sm:gap-0 sm:px-2 ${
              !isLast ? "pb-8 sm:pb-0" : ""
            }`}
          >
            {/* Vertical connector (mobile) */}
            {!isLast ? (
              <span
                className={`absolute left-[15px] top-9 h-[calc(100%-1.75rem)] w-px sm:hidden ${
                  done || current ? "bg-[var(--al-color-lime)]" : "bg-[var(--al-color-border)]"
                }`}
                aria-hidden="true"
              />
            ) : null}

            {/* Horizontal connector (desktop) */}
            {!isLast ? (
              <span
                className={`absolute left-[calc(50%+20px)] top-[15px] hidden h-px w-[calc(100%-40px)] sm:block ${
                  done ? "bg-[var(--al-color-lime)]" : "bg-[var(--al-color-border)]"
                }`}
                aria-hidden="true"
              />
            ) : null}

            <span
              className={`relative z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                current
                  ? "bg-[var(--al-color-lime)] text-[var(--al-color-lime-dark)] ring-4 ring-[rgba(183,229,50,0.22)]"
                  : done
                    ? "bg-[var(--al-color-charcoal)] text-white"
                    : "border border-[var(--al-color-border)] bg-[var(--al-color-surface)] text-[var(--al-color-charcoal-muted)]"
              }`}
              aria-hidden="true"
            >
              {done && !current ? "✓" : index + 1}
            </span>

            <div className="min-w-0 pt-0.5 sm:mt-4 sm:w-full sm:pt-0 sm:text-center">
              <p
                className={`text-sm leading-5 ${
                  current
                    ? "font-semibold text-[var(--al-color-charcoal)]"
                    : done
                      ? "font-medium text-[var(--al-color-charcoal)]"
                      : "text-[var(--al-color-charcoal-muted)]"
                }`}
              >
                {step.label}
              </p>
              {current ? (
                <p className="mt-1.5 text-xs font-medium tracking-wide text-[var(--al-color-lime-dark)]">
                  In progress
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
