import type { ReactNode } from "react";

type Variant = "lime" | "lavender" | "muted" | "danger" | "success" | "warning";

const variantClass: Record<Variant, string> = {
  lime: "al-badge-lime",
  lavender: "al-badge-lavender",
  muted: "al-badge-muted",
  danger: "al-badge-danger",
  success: "al-badge-success",
  warning: "al-badge-warning",
};

export function Badge({
  children,
  variant = "muted",
  className = "",
}: {
  children: ReactNode;
  variant?: Variant;
  className?: string;
}) {
  return (
    <span className={`al-badge ${variantClass[variant]} ${className}`.trim()}>{children}</span>
  );
}
