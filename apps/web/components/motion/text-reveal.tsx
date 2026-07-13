"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ElementType, ReactNode } from "react";
import { easeOutExpo } from "../../lib/motion";

/**
 * Word-by-word blur reveal for hero headlines (cuicui / reactbits style).
 * Preserves real spaces in the DOM so accessible name / e2e text match.
 */
export function TextReveal({
  text,
  className = "",
  as: Tag = "h1",
  delay = 0,
}: {
  text: string;
  className?: string;
  as?: "h1" | "h2" | "p" | "span";
  delay?: number;
}) {
  const reduce = useReducedMotion();
  const words = text.split(" ");
  const Comp = Tag as ElementType;

  if (reduce) {
    return <Comp className={className}>{text}</Comp>;
  }

  return (
    <Comp className={className}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`}>
          <motion.span
            className="inline-block will-change-transform"
            initial={{ opacity: 0, y: 24, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{
              duration: 0.55,
              delay: delay + i * 0.045,
              ease: easeOutExpo,
            }}
          >
            {word}
          </motion.span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </Comp>
  );
}

/** Gradient-animated span for accent phrases inside headings. */
export function GradientReveal({
  children,
  className = "",
  delay = 0.25,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();

  if (reduce) {
    return (
      <span className={`al-gradient-text al-gradient-text-animated ${className}`}>{children}</span>
    );
  }

  return (
    <motion.span
      className={`al-gradient-text al-gradient-text-animated inline-block ${className}`}
      initial={{ opacity: 0, y: 18, filter: "blur(8px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.65, delay, ease: easeOutExpo }}
    >
      {children}
    </motion.span>
  );
}
