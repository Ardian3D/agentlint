import { gradeDescription } from "../../lib/presentation";

export function ScoreCard({
  overall,
  grade,
  compact = false,
}: {
  overall: number;
  grade: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-[var(--al-radius-xl)] bg-[var(--al-color-charcoal)] text-white shadow-[var(--al-shadow-md)] ${
        compact ? "min-w-[120px] px-5 py-4" : "min-w-[148px] px-7 py-6"
      }`}
      aria-label={`Overall score ${overall}, grade ${grade}. ${gradeDescription(grade)}`}
    >
      <p
        className={`font-semibold tabular-nums tracking-tight ${compact ? "text-3xl" : "text-5xl"}`}
      >
        {overall}
      </p>
      <p className={`mt-1 font-semibold ${compact ? "text-sm" : "text-base"}`}>Grade {grade}</p>
      {!compact ? (
        <p className="mt-2 max-w-[10rem] text-center text-xs leading-4 text-white/70">
          {gradeDescription(grade)}
        </p>
      ) : null}
    </div>
  );
}

export function PreviewScoreCard() {
  return (
    <div className="al-card-soft overflow-hidden">
      <div className="border-b border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-5 py-3">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--al-color-charcoal-muted)]">
          Report preview
        </p>
      </div>
      <div className="grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="min-w-0 space-y-2">
          <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">api.example.com</p>
          <p className="text-xs text-[var(--al-color-charcoal-muted)]">
            Deterministic score · score-v1
          </p>
          <ul className="mt-3 space-y-1.5 text-sm text-[var(--al-color-charcoal-muted)]">
            <li className="flex gap-2">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--al-color-lavender-deep)]"
                aria-hidden="true"
              />
              Category breakdown with clear grades
            </li>
            <li className="flex gap-2">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--al-color-lavender-deep)]"
                aria-hidden="true"
              />
              Findings grouped by severity
            </li>
            <li className="flex gap-2">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--al-color-lavender-deep)]"
                aria-hidden="true"
              />
              AI advisory labeled non-scoring
            </li>
          </ul>
        </div>
        <ScoreCard overall={82} grade="B" compact />
      </div>
      <div className="border-t border-[var(--al-color-border)] px-5 py-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            ["Reliability", "88"],
            ["Correctness", "84"],
            ["Hygiene", "79"],
            ["Usability", "80"],
            ["Marketplace", "76"],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-[var(--al-radius-md)] bg-[var(--al-color-surface-muted)] px-2 py-2 text-center"
            >
              <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--al-color-charcoal-muted)]">
                {label}
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] leading-4 text-[var(--al-color-charcoal-soft)]">
          Illustrative layout — live scores come from deterministic checks only.
        </p>
      </div>
    </div>
  );
}
