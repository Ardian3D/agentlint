import { ScoreRing } from "./score-ring";
import { gradeDescription } from "../../lib/presentation";

/** Compact score presentation for report headers — lime ring, text grade. */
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
    <div className="flex flex-col items-center gap-2">
      <ScoreRing overall={overall} grade={grade} size={compact ? "sm" : "lg"} />
      {!compact ? (
        <p className="max-w-[10rem] text-center text-xs leading-4 text-[var(--al-color-charcoal-muted)]">
          {gradeDescription(grade)}
        </p>
      ) : null}
    </div>
  );
}

/** @deprecated Use ReportPreview — kept for import compatibility during redesign */
export { ReportPreview as PreviewScoreCard } from "./report-preview";
