import type { ReactNode } from "react";
import { ButtonLink } from "./buttons";

function StateIcon({
  tone,
  children,
}: {
  tone: "neutral" | "warning" | "danger" | "lime";
  children: ReactNode;
}) {
  const tones = {
    neutral: "bg-[var(--al-color-surface-muted)] text-[var(--al-color-charcoal-muted)]",
    warning: "bg-[var(--al-color-warning-bg)] text-[var(--al-color-warning)]",
    danger: "bg-[var(--al-color-danger-bg)] text-[var(--al-color-danger)]",
    lime: "bg-[rgba(183,229,50,0.22)] text-[var(--al-color-lime-dark)]",
  };
  return (
    <div
      className={`mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full ${tones[tone]}`}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  actionHref,
  actionLabel,
  secondaryHref,
  secondaryLabel,
  tone = "neutral",
  children,
}: {
  title: string;
  body: string;
  actionHref?: string;
  actionLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  tone?: "neutral" | "warning" | "danger" | "lime";
  children?: ReactNode;
}) {
  return (
    <section className="al-card-soft mx-auto max-w-md p-8 text-center sm:p-10" role="status">
      <StateIcon tone={tone}>
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
        </svg>
      </StateIcon>
      <h1 className="text-xl font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-2xl">
        {title}
      </h1>
      <p className="mt-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
      {children}
      {(actionHref && actionLabel) || (secondaryHref && secondaryLabel) ? (
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {actionHref && actionLabel ? (
            <ButtonLink href={actionHref} variant="primary">
              {actionLabel}
            </ButtonLink>
          ) : null}
          {secondaryHref && secondaryLabel ? (
            <ButtonLink href={secondaryHref} variant="secondary">
              {secondaryLabel}
            </ButtonLink>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function ErrorState({
  title,
  body,
  actionHref = "/audit",
  actionLabel = "Start a new audit",
  secondaryHref = "/",
  secondaryLabel = "Back to home",
  tone = "neutral",
  children,
}: {
  title: string;
  body: string;
  actionHref?: string;
  actionLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  tone?: "neutral" | "warning" | "danger";
  children?: ReactNode;
}) {
  return (
    <section className="al-card-soft mx-auto max-w-md p-8 text-center sm:p-10" role="alert">
      <StateIcon tone={tone}>
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
        </svg>
      </StateIcon>
      <h1 className="text-xl font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-2xl">
        {title}
      </h1>
      <p className="mt-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
      {children}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ButtonLink href={actionHref} variant="primary">
          {actionLabel}
        </ButtonLink>
        <ButtonLink href={secondaryHref} variant="secondary">
          {secondaryLabel}
        </ButtonLink>
      </div>
    </section>
  );
}

export function LoadingState({
  title = "Working…",
  body = "Running passive public checks. This usually completes within about a minute.",
}: {
  title?: string;
  body?: string;
}) {
  return (
    <section className="al-card-soft p-8 sm:p-10" aria-live="polite" aria-busy="true">
      <div className="flex items-center gap-3">
        <span
          className="al-pulse inline-block h-3 w-3 rounded-full bg-[var(--al-color-lime)]"
          aria-hidden="true"
        />
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      </div>
      <p className="mt-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
    </section>
  );
}

export function RejectedState({
  body = "This target cannot be audited under the public-target safety policy. Common reasons include private networks, credentials in the URL, or non-public hosts.",
  children,
}: {
  body?: string;
  children?: ReactNode;
}) {
  return (
    <ErrorState
      title="Target rejected"
      body={body}
      actionHref="/audit"
      actionLabel="Try another URL"
      secondaryHref="/"
      secondaryLabel="Back to home"
      tone="warning"
    >
      <ul className="mx-auto mt-4 max-w-xs list-disc space-y-1 pl-5 text-left text-sm text-[var(--al-color-charcoal-muted)]">
        <li>Private or local network targets</li>
        <li>Credentials in the URL</li>
        <li>Query strings or fragments</li>
      </ul>
      {children}
    </ErrorState>
  );
}

export function TimeoutState({
  body = "The audit did not finish within the allowed time window. You can start a new audit with a public URL.",
  children,
}: {
  body?: string;
  children?: ReactNode;
}) {
  return (
    <ErrorState
      title="Audit timed out"
      body={body}
      actionHref="/audit"
      actionLabel="Start a new audit"
      secondaryHref="/"
      secondaryLabel="Back to home"
      tone="warning"
    >
      {children}
    </ErrorState>
  );
}
