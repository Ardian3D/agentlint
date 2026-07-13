import type { ReactNode } from "react";

type Size = "sm" | "md" | "lg" | "xl";

const sizeClass: Record<Size, string> = {
  sm: "al-container-sm",
  md: "al-container-md",
  lg: "al-container-lg",
  xl: "al-container",
};

export function Container({
  children,
  size = "xl",
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  size?: Size;
  className?: string;
  as?: "div" | "section" | "main" | "header" | "footer";
}) {
  return <Tag className={`${sizeClass[size]} ${className}`.trim()}>{children}</Tag>;
}
