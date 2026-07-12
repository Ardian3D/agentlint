"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-16">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="mt-3 text-sm text-[var(--al-color-charcoal-muted)]">
        An unexpected error occurred. You can try again without creating a duplicate audit.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-6 inline-flex w-fit rounded-[12px] bg-[var(--al-color-charcoal)] px-4 py-2 text-sm font-semibold text-white"
      >
        Try again
      </button>
    </main>
  );
}
