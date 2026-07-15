export function ScoreRing({
  overall,
  grade,
  size = "lg",
  label = "Score",
  gradeCaption,
  tone = "success",
  ariaDescription,
}: {
  overall: number;
  grade: string;
  size?: "sm" | "lg";
  /** Product label under the number (e.g. Response hygiene). */
  label?: string;
  /** Caption under Grade letter. */
  gradeCaption?: string;
  /** Visual tone — non-ready endpoints should not use dominant success green. */
  tone?: "success" | "neutral" | "attention";
  ariaDescription?: string;
}) {
  const dim = size === "sm" ? 96 : 120;
  const stroke = size === "sm" ? 8 : 10;
  const radius = (dim - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, overall));
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    tone === "success"
      ? "var(--al-color-lime)"
      : tone === "attention"
        ? "var(--al-color-warning, #d4a017)"
        : "var(--al-color-charcoal-soft, #8a8f98)";

  const description =
    ariaDescription ??
    `${label} ${overall}, grade ${grade}${gradeCaption ? `. ${gradeCaption}` : ""}`;

  return (
    <div
      className="relative flex shrink-0 flex-col items-center justify-center"
      style={{ width: dim, height: dim }}
      role="img"
      aria-label={description}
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
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-1 text-center">
        <p
          className={`font-[family-name:var(--al-font-display)] font-bold tabular-nums tracking-tight text-[var(--al-color-charcoal)] ${
            size === "sm" ? "text-2xl" : "text-3xl"
          }`}
        >
          {overall}
        </p>
        <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-[var(--al-color-charcoal-muted)]">
          Grade {grade}
        </p>
      </div>
    </div>
  );
}
