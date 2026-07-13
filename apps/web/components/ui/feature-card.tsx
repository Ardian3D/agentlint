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
    <article className="al-card flex h-full flex-col gap-3 p-6 transition hover:shadow-[var(--al-shadow-md)]">
      {step != null ? (
        <span className="al-badge al-badge-lavender w-fit">Step {step}</span>
      ) : icon ? (
        <div
          className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--al-color-lavender-soft)] text-[var(--al-color-lavender-deep)]"
          aria-hidden="true"
        >
          {icon}
        </div>
      ) : null}
      <h3 className="text-base font-semibold tracking-tight text-[var(--al-color-charcoal)]">
        {title}
      </h3>
      <p className="text-sm leading-6 text-[var(--al-color-charcoal-muted)]">{body}</p>
    </article>
  );
}
