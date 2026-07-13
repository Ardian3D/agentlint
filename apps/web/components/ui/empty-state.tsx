import type { ReactNode } from "react";
import { ButtonLink } from "./buttons";

export function EmptyState({
  title,
  body,
  actionHref,
  actionLabel,
  children,
}: {
  title: string;
  body: string;
  actionHref?: string;
  actionLabel?: string;
  children?: ReactNode;
}) {
  return (
    <section className="al-card-soft mx-auto max-w-lg p-8 text-center sm:p-10" role="status">
      <div
        className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--al-color-lavender-soft)] text-[var(--al-color-lavender-deep)]"
        aria-hidden="true"
      >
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
      </div>
      <h1 className="text-xl font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-2xl">
        {title}
      </h1>
      <p className="mt-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
      {children}
      {actionHref && actionLabel ? (
        <div className="mt-6 flex justify-center">
          <ButtonLink href={actionHref} variant="primary">
            {actionLabel}
          </ButtonLink>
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
  children,
}: {
  title: string;
  body: string;
  actionHref?: string;
  actionLabel?: string;
  children?: ReactNode;
}) {
  return (
    <section className="al-card-soft mx-auto max-w-lg p-8 sm:p-10" role="alert">
      <div
        className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--al-color-danger-bg)] text-[var(--al-color-danger)]"
        aria-hidden="true"
      >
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
      </div>
      <h1 className="text-xl font-semibold tracking-tight text-[var(--al-color-charcoal)] sm:text-2xl">
        {title}
      </h1>
      <p className="mt-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
      {children}
      <div className="mt-6 flex flex-wrap gap-3">
        <ButtonLink href={actionHref} variant="primary">
          {actionLabel}
        </ButtonLink>
        <ButtonLink href="/" variant="secondary">
          Back to home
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
          className="al-pulse inline-block h-3 w-3 rounded-full bg-[var(--al-color-lavender-deep)]"
          aria-hidden="true"
        />
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      </div>
      <p className="mt-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
    </section>
  );
}
