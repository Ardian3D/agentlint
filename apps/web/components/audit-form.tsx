"use client";

import { useId, type FormEvent } from "react";
import type { AuditFormValues, AuditMode } from "../lib/audit-form-values";

export type AuditFormProps = {
  values: AuditFormValues;
  onChange: (next: Partial<AuditFormValues>) => void;
  mode: AuditMode;
  /** Free mode submit; paid mode uses external payment actions. */
  onFreeSubmit?: (event: FormEvent) => void | Promise<void>;
  busy?: boolean;
  error?: string | null;
  /** Hide primary free CTA (paid mode). */
  showFreeCta?: boolean;
  compact?: boolean;
};

/**
 * Shared audit form for Free preview and Paid audit modes.
 * One Target URL field only — parent owns values so mode switches preserve them.
 */
export function AuditForm({
  values,
  onChange,
  mode,
  onFreeSubmit,
  busy = false,
  error = null,
  showFreeCta = true,
  compact = false,
}: AuditFormProps) {
  const urlId = useId();
  const nameId = useId();
  const descId = useId();
  const consentId = useId();
  const errorId = useId();
  const statusId = useId();

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (mode === "paid") {
      // Paid actions live in the payment panel; form submit is a no-op.
      return;
    }
    if (onFreeSubmit) {
      await onFreeSubmit(event);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className={compact ? "space-y-4" : "al-card-soft space-y-6 p-6 sm:p-8"}
      noValidate
      aria-describedby={error ? errorId : undefined}
      data-testid="shared-audit-form"
      data-mode={mode}
    >
      <div className="space-y-2">
        <label
          htmlFor={urlId}
          className="block text-sm font-semibold text-[var(--al-color-charcoal)]"
        >
          Public agent or API URL
        </label>
        <input
          id={urlId}
          name="targetUrl"
          type="text"
          inputMode="url"
          autoComplete="url"
          disabled={busy}
          value={values.targetUrl}
          onChange={(e) => onChange({ targetUrl: e.target.value })}
          placeholder="https://api.example.com/agent"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${urlId}-hint ${errorId}` : `${urlId}-hint`}
          data-testid="shared-target-url"
          className={`al-input min-w-0 break-all ${compact ? "" : "al-input-lg"}`}
        />
        <p id={`${urlId}-hint`} className="text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
          Must be a public HTTP(S) URL. Paths are allowed. Do not include credentials, query
          parameters (?…), or fragments (#…).
        </p>
      </div>

      {!compact && (
        <div className="grid gap-5 sm:grid-cols-1">
          <div className="space-y-2">
            <label
              htmlFor={nameId}
              className="block text-sm font-medium text-[var(--al-color-charcoal-muted)]"
            >
              Service name{" "}
              <span className="font-normal text-[var(--al-color-charcoal-soft)]">(optional)</span>
            </label>
            <input
              id={nameId}
              name="serviceName"
              type="text"
              maxLength={200}
              disabled={busy}
              value={values.serviceName}
              onChange={(e) => onChange({ serviceName: e.target.value })}
              data-testid="shared-service-name"
              className="al-input"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor={descId}
              className="block text-sm font-medium text-[var(--al-color-charcoal-muted)]"
            >
              Short description{" "}
              <span className="font-normal text-[var(--al-color-charcoal-soft)]">(optional)</span>
            </label>
            <textarea
              id={descId}
              name="serviceDescription"
              maxLength={2000}
              rows={3}
              disabled={busy}
              value={values.serviceDescription}
              onChange={(e) => onChange({ serviceDescription: e.target.value })}
              data-testid="shared-service-description"
              className="al-input resize-y"
            />
          </div>
        </div>
      )}

      <div className="flex items-start gap-3 rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-4 py-3">
        <input
          id={consentId}
          name="consent"
          type="checkbox"
          checked={values.consent}
          disabled={busy}
          onChange={(e) => onChange({ consent: e.target.checked })}
          data-testid="shared-consent"
          className="mt-1 h-4 w-4 rounded border-[var(--al-color-border-strong)] accent-[var(--al-color-lime-dark)]"
        />
        <label
          htmlFor={consentId}
          className="text-sm leading-6 text-[var(--al-color-charcoal-muted)]"
        >
          I confirm this endpoint is publicly reachable and I am authorized to request a passive
          readiness audit. No credentials are required or accepted.
        </label>
      </div>

      {error && (
        <p
          id={errorId}
          role="alert"
          data-testid="shared-form-error"
          className="rounded-[var(--al-radius-md)] border border-[var(--al-color-danger-border)] bg-[var(--al-color-danger-bg)] px-4 py-3 text-sm text-[var(--al-color-danger)]"
        >
          {error}
        </p>
      )}

      <p id={statusId} className="sr-only" aria-live="polite">
        {busy && mode === "free" ? "Submitting audit" : ""}
      </p>

      {showFreeCta && mode === "free" ? (
        <button
          type="submit"
          disabled={busy}
          data-testid="free-start-audit"
          className="al-btn al-btn-primary al-btn-lg al-btn-full al-shimmer sm:w-auto"
        >
          {busy ? "Starting audit…" : "Start readiness audit"}
        </button>
      ) : null}

      {mode === "paid" ? (
        <p
          className="text-sm leading-6 text-[var(--al-color-charcoal-muted)]"
          data-testid="paid-form-hint"
        >
          Complete the payment steps on the right (or below on mobile). The same target URL is used
          for the paid challenge and audit.
        </p>
      ) : null}
    </form>
  );
}
