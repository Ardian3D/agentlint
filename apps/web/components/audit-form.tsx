"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ApiClientError, createAudit } from "../lib/api-client";
import { validateTargetUrlClient } from "../lib/validate-url";

type FormState =
  "idle" | "validating" | "submitting" | "accepted" | "rejected" | "rate_limited" | "server_error";

export function AuditForm({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const urlId = useId();
  const nameId = useId();
  const descId = useId();
  const consentId = useId();
  const errorId = useId();
  const statusId = useId();

  const [targetUrl, setTargetUrl] = useState("");
  const [serviceName, setServiceName] = useState("");
  const [serviceDescription, setServiceDescription] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<FormState>("idle");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setState("validating");

    const validation = validateTargetUrlClient(targetUrl);
    if (!validation.ok) {
      setError(validation.message);
      setState("idle");
      return;
    }
    if (!consent) {
      setError("Confirm that the target is public and you are authorized to audit it.");
      setState("idle");
      return;
    }

    setState("submitting");
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `web-${Date.now()}`;

      const result = await createAudit(
        {
          targetUrl: validation.normalized,
          serviceName: serviceName.trim() || undefined,
          serviceDescription: serviceDescription.trim() || undefined,
          reportVisibility: "unlisted",
        },
        { idempotencyKey },
      );

      setState("accepted");
      router.push(`/audits/${encodeURIComponent(result.data.publicHandle)}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          setState("rate_limited");
          setError(err.message || "Too many requests. Please try again later.");
          return;
        }
        if (
          err.status === 403 ||
          err.code === "TARGET_PRIVATE_NETWORK" ||
          err.code === "TARGET_BLOCKED"
        ) {
          setState("rejected");
          setError(err.message || "Target cannot be audited under public-target safety policy.");
          return;
        }
        if (err.status >= 400 && err.status < 500) {
          setState("idle");
          setError(err.message);
          return;
        }
        setState("server_error");
        setError("Something went wrong while starting the audit. Please try again.");
        return;
      }
      setState("server_error");
      setError("Network error. Check your connection and try again.");
    }
  }

  const busy = state === "submitting" || state === "validating" || state === "accepted";

  return (
    <form
      onSubmit={onSubmit}
      className={compact ? "space-y-4" : "al-card-soft space-y-6 p-6 sm:p-8"}
      noValidate
      aria-describedby={error ? errorId : undefined}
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
          value={targetUrl}
          onChange={(e) => setTargetUrl(e.target.value)}
          placeholder="https://api.example.com/agent"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${urlId}-hint ${errorId}` : `${urlId}-hint`}
          className={`al-input ${compact ? "" : "al-input-lg"}`}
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
              value={serviceName}
              onChange={(e) => setServiceName(e.target.value)}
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
              value={serviceDescription}
              onChange={(e) => setServiceDescription(e.target.value)}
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
          checked={consent}
          disabled={busy}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-1 h-4 w-4 rounded border-[var(--al-color-border-strong)] accent-[var(--al-color-lavender-deep)]"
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
          className="rounded-[var(--al-radius-md)] border border-[var(--al-color-danger-border)] bg-[var(--al-color-danger-bg)] px-4 py-3 text-sm text-[var(--al-color-danger)]"
        >
          {error}
        </p>
      )}

      <p id={statusId} className="sr-only" aria-live="polite">
        {state === "submitting"
          ? "Submitting audit"
          : state === "accepted"
            ? "Audit accepted, redirecting"
            : state === "rate_limited"
              ? "Rate limited"
              : ""}
      </p>

      <button
        type="submit"
        disabled={busy}
        className="al-btn al-btn-primary al-btn-lg al-btn-full al-shimmer sm:w-auto"
      >
        {busy ? "Starting audit…" : "Start readiness audit"}
      </button>
    </form>
  );
}
