"use client";

import { useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

/** Infinite horizontal marquee — pauses when reduced-motion is preferred. */
export function Marquee({
  children,
  className = "",
  speed = 35,
}: {
  children: ReactNode;
  className?: string;
  speed?: number;
}) {
  const reduce = useReducedMotion();

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div
        className={`flex w-max gap-4 ${reduce ? "" : "al-marquee"}`}
        style={reduce ? undefined : { animationDuration: `${speed}s` }}
      >
        <div className="flex shrink-0 items-center gap-4">{children}</div>
        {!reduce ? (
          <div className="flex shrink-0 items-center gap-4" aria-hidden="true">
            {children}
          </div>
        ) : null}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-[var(--al-color-off-white)] to-transparent sm:w-24" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-[var(--al-color-off-white)] to-transparent sm:w-24" />
    </div>
  );
}
