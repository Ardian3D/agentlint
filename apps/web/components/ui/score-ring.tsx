import { gradeDescription } from "../../lib/presentation";

export function ScoreRing({
  overall,
  grade,
  size = "lg",
}: {
  overall: number;
  grade: string;
  size?: "sm" | "lg";
}) {
  const dim = size === "sm" ? 96 : 120;
  const stroke = size === "sm" ? 8 : 10;
  const radius = (dim - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, overall));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative flex shrink-0 flex-col items-center justify-center"
      style={{ width: dim, height: dim }}
      aria-label={`Overall score ${overall}, grade ${grade}. ${gradeDescription(grade)}`}
    >
      <svg width={dim} height={dim} className="-rotate-90" aria-hidden="true">
        <circle
          cx={dim / 2}
          cy={dim / 2}
          r={radius}
          fill="none"
          stroke="var(--al-color-border)"
          strokeWidth={stroke}
        />
        <circle
          cx={dim / 2}
          cy={dim / 2}
          r={radius}
          fill="none"
          stroke="var(--al-color-lime)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p
          className={`font-[family-name:var(--al-font-display)] font-bold tabular-nums tracking-tight text-[var(--al-color-charcoal)] ${
            size === "sm" ? "text-2xl" : "text-3xl"
          }`}
        >
          {overall}
        </p>
        <p className="text-xs font-semibold text-[var(--al-color-charcoal-muted)]">Grade {grade}</p>
      </div>
    </div>
  );
}
