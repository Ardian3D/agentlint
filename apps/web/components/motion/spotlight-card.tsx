"use client";

import { motion, useMotionTemplate, useMotionValue, useReducedMotion } from "motion/react";
import type { MouseEvent, ReactNode } from "react";

/**
 * Spotlight / magnetic-border card inspired by modern component libraries
 * (reactbits / 21st.dev style) — soft radial highlight follows the cursor.
 */
export function SpotlightCard({
  children,
  className = "",
  spotlightColor = "rgba(124, 108, 240, 0.16)",
}: {
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
}) {
  const reduce = useReducedMotion();
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  function onMove(e: MouseEvent<HTMLDivElement>) {
    if (reduce) return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
  }

  const background = useMotionTemplate`
    radial-gradient(420px circle at ${mouseX}px ${mouseY}px, ${spotlightColor}, transparent 55%)
  `;

  return (
    <div
      onMouseMove={onMove}
      className={`group relative overflow-hidden rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-white/80 shadow-[var(--al-shadow-sm)] backdrop-blur-sm transition-shadow duration-300 hover:shadow-[var(--al-shadow-md)] ${className}`}
    >
      {!reduce ? (
        <motion.div
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{ background }}
          aria-hidden="true"
        />
      ) : null}
      <div className="relative z-[1]">{children}</div>
    </div>
  );
}
