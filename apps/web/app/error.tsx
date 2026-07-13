"use client";

import { ButtonLink, PrimaryButton } from "../components/ui/buttons";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-16"
    >
      <div className="al-card-soft p-8 sm:p-10">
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
        <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
          An unexpected error occurred. You can try again without creating a duplicate audit.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <PrimaryButton onClick={reset} variant="primary">
            Try again
          </PrimaryButton>
          <ButtonLink href="/" variant="secondary">
            Back to home
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
