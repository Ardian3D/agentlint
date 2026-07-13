"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { fadeUp, staggerContainer } from "../../lib/motion";

export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();

  if (reduce) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      variants={fadeUp}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-60px 0px" }}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

export function Stagger({
  children,
  className = "",
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "ul" | "ol" | "section";
}) {
  const reduce = useReducedMotion();

  if (reduce) {
    if (as === "ul") return <ul className={className}>{children}</ul>;
    if (as === "ol") return <ol className={className}>{children}</ol>;
    if (as === "section") return <section className={className}>{children}</section>;
    return <div className={className}>{children}</div>;
  }

  const Comp =
    as === "ul"
      ? motion.ul
      : as === "ol"
        ? motion.ol
        : as === "section"
          ? motion.section
          : motion.div;

  return (
    <Comp
      className={className}
      variants={staggerContainer}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-40px 0px" }}
    >
      {children}
    </Comp>
  );
}

export function StaggerItem({
  children,
  className = "",
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "li" | "article";
}) {
  const reduce = useReducedMotion();

  if (reduce) {
    if (as === "li") return <li className={className}>{children}</li>;
    if (as === "article") return <article className={className}>{children}</article>;
    return <div className={className}>{children}</div>;
  }

  const Comp = as === "li" ? motion.li : as === "article" ? motion.article : motion.div;

  return (
    <Comp className={className} variants={fadeUp}>
      {children}
    </Comp>
  );
}
