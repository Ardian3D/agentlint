"use client";

import type { AuditMode } from "../lib/audit-form-values";

/**
 * Accessible mode selector for Free preview vs Paid audit.
 * Single selection; preserves form values in parent (does not own form state).
 */
export function AuditModeSelector(props: {
  mode: AuditMode;
  onModeChange: (mode: AuditMode) => void;
  disabled?: boolean;
}) {
  const { mode, onModeChange, disabled } = props;

  return (
    <div
      className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-1.5 shadow-[var(--al-shadow-xs)]"
      data-testid="audit-mode-selector"
    >
      <div role="tablist" aria-label="Audit mode" className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        <button
          type="button"
          role="tab"
          id="audit-mode-free"
          aria-selected={mode === "free"}
          aria-controls="audit-mode-panel"
          tabIndex={mode === "free" ? 0 : -1}
          disabled={disabled}
          data-testid="audit-mode-free"
          onClick={() => onModeChange("free")}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
              e.preventDefault();
              onModeChange("paid");
              document.getElementById("audit-mode-paid")?.focus();
            }
          }}
          className={[
            "rounded-[var(--al-radius-lg)] px-4 py-3 text-left transition-colors",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-dark)]",
            mode === "free"
              ? "bg-[var(--al-color-lime-soft)] text-[var(--al-color-charcoal)] shadow-[var(--al-shadow-xs)]"
              : "text-[var(--al-color-charcoal-muted)] hover:bg-[var(--al-color-surface-muted)]",
            disabled ? "cursor-not-allowed opacity-60" : "",
          ].join(" ")}
        >
          <span className="block text-sm font-semibold">Free preview</span>
          <span className="mt-0.5 block text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
            Start a passive readiness audit without payment
          </span>
        </button>
        <button
          type="button"
          role="tab"
          id="audit-mode-paid"
          aria-selected={mode === "paid"}
          aria-controls="audit-mode-panel"
          tabIndex={mode === "paid" ? 0 : -1}
          disabled={disabled}
          data-testid="audit-mode-paid"
          onClick={() => onModeChange("paid")}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
              e.preventDefault();
              onModeChange("free");
              document.getElementById("audit-mode-free")?.focus();
            }
          }}
          className={[
            "rounded-[var(--al-radius-lg)] px-4 py-3 text-left transition-colors",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-dark)]",
            mode === "paid"
              ? "bg-[var(--al-color-lime-soft)] text-[var(--al-color-charcoal)] shadow-[var(--al-shadow-xs)]"
              : "text-[var(--al-color-charcoal-muted)] hover:bg-[var(--al-color-surface-muted)]",
            disabled ? "cursor-not-allowed opacity-60" : "",
          ].join(" ")}
        >
          <span className="block text-sm font-semibold">Paid audit — X Layer testnet</span>
          <span className="mt-0.5 block text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
            x402 payment on testnet before the paid ASP path starts
          </span>
        </button>
      </div>
    </div>
  );
}
