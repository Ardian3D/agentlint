"use client";

import { useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

/**
 * Animated gradient border beam around a card (21st.dev / reactbits style).
 */
export function BorderBeam({
  children,
  className = "",
  innerClassName = "",
}: {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
}) {
  const reduce = useReducedMotion();

  return (
    <div className={`al-border-beam relative ${className}`}>
      {!reduce ? <span className="al-border-beam-glow" aria-hidden="true" /> : null}
      <div
        className={`relative z-[1] h-full w-full overflow-hidden rounded-[calc(var(--al-radius-2xl)-1px)] bg-[linear-gradient(160deg,rgba(255,255,255,0.97),rgba(255,255,255,0.88))] ${innerClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
