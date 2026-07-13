import { gradeDescription } from "../../lib/presentation";
import { CountUp } from "../motion/count-up";
import { BorderBeam } from "../motion/border-beam";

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
      className={`relative flex flex-col items-center justify-center overflow-hidden rounded-[var(--al-radius-xl)] bg-[linear-gradient(160deg,#14171d_0%,#0c0e12_55%,#1a1430_100%)] text-white shadow-[var(--al-shadow-lg)] ${
        compact ? "min-w-[128px] px-5 py-4" : "min-w-[156px] px-7 py-6"
      }`}
      aria-label={`Overall score ${overall}, grade ${grade}. ${gradeDescription(grade)}`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        aria-hidden="true"
        style={{
          background:
            "radial-gradient(circle at 70% 20%, rgba(124,108,240,0.4), transparent 55%), radial-gradient(circle at 20% 90%, rgba(200,255,61,0.12), transparent 50%)",
        }}
      />
      <div
        className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-[rgba(124,108,240,0.35)] blur-2xl"
        aria-hidden="true"
      />
      <p
        className={`relative font-[family-name:var(--al-font-display)] font-bold tabular-nums tracking-tight ${compact ? "text-3xl" : "text-5xl"}`}
      >
        <CountUp value={overall} />
      </p>
      <p
        className={`relative mt-1 font-[family-name:var(--al-font-display)] font-semibold ${compact ? "text-sm" : "text-base"}`}
      >
        Grade {grade}
      </p>
      {!compact ? (
        <p className="relative mt-2 max-w-[10rem] text-center text-xs leading-4 text-white/70">
          {gradeDescription(grade)}
        </p>
      ) : null}
    </div>
  );
}

export function PreviewScoreCard() {
  return (
    <BorderBeam>
      <div className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--al-color-border)] bg-white/50 px-5 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--al-color-charcoal-muted)]">
            Report preview
          </p>
          <span className="al-badge al-badge-success">Live layout</span>
        </div>
        <div className="grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
          <div className="min-w-0 space-y-2">
            <p className="font-[family-name:var(--al-font-display)] text-sm font-bold text-[var(--al-color-charcoal)]">
              api.example.com
            </p>
            <p className="text-xs text-[var(--al-color-charcoal-muted)]">
              Deterministic score · score-v1
            </p>
            <ul className="mt-3 space-y-1.5 text-sm text-[var(--al-color-charcoal-muted)]">
              {[
                "Category breakdown with clear grades",
                "Findings grouped by severity",
                "AI advisory labeled non-scoring",
              ].map((line) => (
                <li key={line} className="flex gap-2">
                  <span
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--al-color-lavender-deep)] shadow-[0_0_6px_rgba(124,108,240,0.5)]"
                    aria-hidden="true"
                  />
                  {line}
                </li>
              ))}
            </ul>
          </div>
          <ScoreCard overall={82} grade="B" compact />
        </div>
        <div className="border-t border-[var(--al-color-border)] px-5 py-4 sm:px-6">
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
                className="rounded-[var(--al-radius-md)] bg-[var(--al-color-surface-muted)]/80 px-2 py-2.5 text-center transition duration-200 hover:-translate-y-0.5 hover:bg-[var(--al-color-lavender-soft)]"
              >
                <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--al-color-charcoal-muted)]">
                  {label}
                </p>
                <p className="mt-0.5 font-[family-name:var(--al-font-display)] text-sm font-bold tabular-nums">
                  {value}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-4 text-[var(--al-color-charcoal-soft)]">
            Illustrative layout — live scores come from deterministic checks only.
          </p>
        </div>
      </div>
    </BorderBeam>
  );
}
