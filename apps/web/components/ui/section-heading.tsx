import type { ReactNode } from "react";

export function SectionHeading({
  label,
  title,
  description,
  align = "left",
  id,
}: {
  label?: string;
  title: string;
  description?: ReactNode;
  align?: "left" | "center";
  id?: string;
}) {
  const alignClass = align === "center" ? "items-center text-center mx-auto" : "items-start";

  return (
    <div className={`flex max-w-2xl flex-col gap-3.5 ${alignClass}`}>
      {label ? <p className="al-section-label">{label}</p> : null}
      <h2 id={id} className="al-section-title al-display">
        {title}
      </h2>
      {description ? <div className="al-section-lead">{description}</div> : null}
    </div>
  );
}
