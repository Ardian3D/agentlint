"use client";

import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  href: string;
  children: ReactNode;
  variant?: "primary" | "accent";
  size?: "md" | "lg";
  className?: string;
};

/**
 * Shimmer CTA inspired by modern button treatments (uiverse / 21st.dev style).
 * Uses CSS-only sheen — no heavy JS.
 */
export function ShimmerButton({
  href,
  children,
  variant = "primary",
  size = "lg",
  className = "",
}: Props) {
  const isHash = href.startsWith("#");
  const base =
    variant === "accent" ? "al-btn al-btn-accent al-shimmer" : "al-btn al-btn-primary al-shimmer";
  const sizeClass = size === "lg" ? "al-btn-lg" : "";
  const cls = `${base} ${sizeClass} ${className}`.trim();

  if (isHash) {
    return (
      <a href={href} className={cls}>
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}
