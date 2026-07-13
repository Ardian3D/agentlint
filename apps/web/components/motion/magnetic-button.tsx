"use client";

import Link from "next/link";
import { motion, useMotionValue, useSpring, useReducedMotion } from "motion/react";
import type { MouseEvent, ReactNode } from "react";

type Props = {
  href: string;
  children: ReactNode;
  variant?: "primary" | "accent";
  size?: "md" | "lg";
  className?: string;
};

/**
 * Magnetic CTA — button leans toward the cursor (reactbits / 21st.dev style).
 * Falls back to a normal link when reduced-motion is preferred.
 */
export function MagneticButton({
  href,
  children,
  variant = "primary",
  size = "lg",
  className = "",
}: Props) {
  const reduce = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 220, damping: 18, mass: 0.4 });
  const springY = useSpring(y, { stiffness: 220, damping: 18, mass: 0.4 });

  function onMove(e: MouseEvent<HTMLAnchorElement>) {
    if (reduce) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    x.set(dx * 0.28);
    y.set(dy * 0.28);
  }

  function onLeave() {
    x.set(0);
    y.set(0);
  }

  const base =
    variant === "accent" ? "al-btn al-btn-accent al-shimmer" : "al-btn al-btn-primary al-shimmer";
  const sizeClass = size === "lg" ? "al-btn-lg" : "";
  const cls = `${base} ${sizeClass} ${className}`.trim();
  const isHash = href.startsWith("#");

  if (reduce) {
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

  if (isHash) {
    return (
      <motion.a
        href={href}
        className={cls}
        style={{ x: springX, y: springY }}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
        whileTap={{ scale: 0.97 }}
      >
        {children}
      </motion.a>
    );
  }

  return (
    <motion.div style={{ x: springX, y: springY }} className="inline-flex">
      <Link
        href={href}
        className={cls}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
      >
        {children}
      </Link>
    </motion.div>
  );
}
