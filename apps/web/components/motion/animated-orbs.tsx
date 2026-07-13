"use client";

import { motion, useReducedMotion } from "motion/react";

/** Soft floating mesh orbs — decorative only. */
export function AnimatedOrbs({ className = "" }: { className?: string }) {
  const reduce = useReducedMotion();

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <div className="al-mesh absolute inset-0 opacity-70" />
      {reduce ? (
        <>
          <div className="absolute -right-20 -top-24 h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(circle,rgba(124,108,240,0.28),transparent_68%)] blur-2xl" />
          <div className="absolute -left-16 bottom-0 h-[22rem] w-[22rem] rounded-full bg-[radial-gradient(circle,rgba(200,255,61,0.16),transparent_70%)] blur-2xl" />
        </>
      ) : (
        <>
          <motion.div
            className="absolute -right-20 -top-24 h-[30rem] w-[30rem] rounded-full bg-[radial-gradient(circle,rgba(124,108,240,0.32),transparent_68%)] blur-2xl"
            animate={{ x: [0, -30, 12, 0], y: [0, 24, -10, 0], scale: [1, 1.06, 0.98, 1] }}
            transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute -left-20 top-1/3 h-[22rem] w-[22rem] rounded-full bg-[radial-gradient(circle,rgba(200,255,61,0.18),transparent_70%)] blur-2xl"
            animate={{ x: [0, 28, -8, 0], y: [0, -18, 14, 0], scale: [1, 1.08, 0.96, 1] }}
            transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute bottom-[-4rem] right-1/4 h-[18rem] w-[18rem] rounded-full bg-[radial-gradient(circle,rgba(167,139,250,0.2),transparent_70%)] blur-2xl"
            animate={{ x: [0, -18, 20, 0], y: [0, 12, -16, 0] }}
            transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
          />
        </>
      )}
      <div className="al-grid-fade absolute inset-0 opacity-[0.35]" />
    </div>
  );
}
