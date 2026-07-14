"use client";

import type { AuditMode } from "../lib/audit-form-values";

/**
 * Accessible segmented mode selector for Free preview vs Paid audit.
 * Active state: dark charcoal background + white text (clear without hover).
 * Single selection; preserves form values in parent (does not own form state).
 */
export function AuditModeSelector(props: {
  mode: AuditMode;
  onModeChange: (mode: AuditMode) => void;
  disabled?: boolean;
}) {
  const { mode, onModeChange, disabled } = props;

  const segmentClass = (active: boolean) =>
    [
      "min-h-[3.25rem] rounded-[var(--al-radius-lg)] px-4 py-3 text-left",
      // No transition on background — e2e and users need solid active fill immediately.
      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-dark)]",
      active
        ? // Explicit opaque charcoal (not translucent) so active is unambiguous.
          "bg-[var(--al-color-charcoal)] text-white shadow-[var(--al-shadow-sm)] !bg-[var(--al-color-charcoal)]"
        : "bg-transparent text-[var(--al-color-charcoal)] hover:bg-[var(--al-color-surface-muted)]",
      disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
    ].join(" ");

  const titleClass = (active: boolean) =>
    [
      "block text-sm font-semibold tracking-tight",
      active ? "text-white" : "text-[var(--al-color-charcoal)]",
    ].join(" ");

  const descClass = (active: boolean) =>
    [
      "mt-0.5 block text-xs leading-5",
      active ? "text-white/75" : "text-[var(--al-color-charcoal-muted)]",
    ].join(" ");

  return (
    <div
      className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-1.5 shadow-[var(--al-shadow-xs)]"
      data-testid="audit-mode-selector"
      data-selector-style="segmented"
    >
      <p className="sr-only" id="audit-mode-selector-label">
        Choose audit mode
      </p>
      <div
        role="tablist"
        aria-labelledby="audit-mode-selector-label"
        aria-label="Audit mode"
        className="grid grid-cols-1 gap-1 sm:grid-cols-2"
      >
        <button
          type="button"
          role="tab"
          id="audit-mode-free"
          aria-selected={mode === "free"}
          aria-controls="audit-mode-panel"
          tabIndex={mode === "free" ? 0 : -1}
          disabled={disabled}
          data-testid="audit-mode-free"
          data-active={mode === "free" ? "true" : "false"}
          onClick={() => onModeChange("free")}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
              e.preventDefault();
              onModeChange("paid");
              document.getElementById("audit-mode-paid")?.focus();
            }
          }}
          className={segmentClass(mode === "free")}
        >
          <span className={titleClass(mode === "free")}>Free preview</span>
          <span className={descClass(mode === "free")}>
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
          data-active={mode === "paid" ? "true" : "false"}
          onClick={() => onModeChange("paid")}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
              e.preventDefault();
              onModeChange("free");
              document.getElementById("audit-mode-free")?.focus();
            }
          }}
          className={segmentClass(mode === "paid")}
        >
          <span className={titleClass(mode === "paid")}>Paid audit — X Layer testnet</span>
          <span className={descClass(mode === "paid")}>
            x402 payment on testnet before the paid ASP path starts
          </span>
        </button>
      </div>
    </div>
  );
}
