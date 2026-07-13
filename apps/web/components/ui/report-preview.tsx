import { ScoreRing } from "./score-ring";
import { CategoryBar } from "./category-bar";

const PREVIEW_CATEGORIES = [
  { label: "Reliability", value: 88 },
  { label: "API correctness", value: 84 },
  { label: "Security hygiene", value: 79 },
  { label: "Agent usability", value: 80 },
  { label: "Marketplace readiness", value: 76 },
] as const;

export function ReportPreview() {
  return (
    <div className="al-card-soft overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-5 py-3">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--al-color-charcoal-muted)]">
          Report preview
        </p>
        <span className="al-badge al-badge-lime">Example</span>
      </div>
      <div className="grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
        <div className="min-w-0 space-y-2">
          <p className="font-[family-name:var(--al-font-display)] text-base font-bold text-[var(--al-color-charcoal)]">
            api.example.com
          </p>
          <p className="text-xs text-[var(--al-color-charcoal-muted)]">
            Deterministic score · engine audit-engine-v1
          </p>
          <ul className="mt-3 space-y-1.5 text-sm text-[var(--al-color-charcoal-muted)]">
            {[
              "Category breakdown with clear scores",
              "Findings grouped by severity",
              "AI advisory labeled non-scoring",
            ].map((line) => (
              <li key={line} className="flex gap-2">
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--al-color-lime)]"
                  aria-hidden="true"
                />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <ScoreRing overall={82} grade="B" size="sm" />
      </div>
      <div className="space-y-3 border-t border-[var(--al-color-border)] px-5 py-4 sm:px-6">
        {PREVIEW_CATEGORIES.map((cat) => (
          <CategoryBar key={cat.label} label={cat.label} value={cat.value} />
        ))}
        <p className="pt-1 text-[11px] leading-4 text-[var(--al-color-charcoal-soft)]">
          Illustrative layout — live scores come from deterministic checks only.
        </p>
      </div>
    </div>
  );
}
