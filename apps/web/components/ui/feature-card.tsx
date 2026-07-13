import type { ReactNode } from "react";

export function FeatureCard({
  icon,
  title,
  body,
  step,
}: {
  icon?: ReactNode;
  title: string;
  body: string;
  step?: string | number;
}) {
  return (
    <article className="al-card group relative flex h-full flex-col gap-4 overflow-hidden p-6 transition duration-300 hover:-translate-y-1.5 hover:shadow-[var(--al-shadow-md)] sm:p-7">
      <div
        className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[radial-gradient(circle,rgba(124,108,240,0.16),transparent_70%)] opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[rgba(124,108,240,0.35)] to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        aria-hidden="true"
      />
      {step != null ? (
        <span className="al-badge al-badge-lavender w-fit">Step {step}</span>
      ) : icon ? (
        <div
          className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--al-color-lavender-soft)] to-white text-[var(--al-color-lavender-deep)] shadow-[var(--al-shadow-xs)] ring-1 ring-[rgba(124,108,240,0.12)] transition duration-300 group-hover:scale-105"
          aria-hidden="true"
        >
          {icon}
        </div>
      ) : (
        <div
          className="h-1 w-12 rounded-full bg-gradient-to-r from-[var(--al-color-lavender-deep)] to-[var(--al-color-lime)]"
          aria-hidden="true"
        />
      )}
      <h3 className="font-[family-name:var(--al-font-display)] text-[1.1rem] font-bold tracking-tight text-[var(--al-color-charcoal)]">
        {title}
      </h3>
      <p className="text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
    </article>
  );
}
