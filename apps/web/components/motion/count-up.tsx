"use client";

import { animate, useInView, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useRef } from "react";

export function CountUp({
  value,
  duration = 1.2,
  className = "",
}: {
  value: number;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-20px" });
  const reduce = useReducedMotion();
  const motionValue = useMotionValue(reduce ? value : 0);
  const rounded = useTransform(motionValue, (latest) => Math.round(latest));
  const displayRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      motionValue.set(value);
      return;
    }
    const controls = animate(motionValue, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
    });
    return () => controls.stop();
  }, [inView, value, duration, reduce, motionValue]);

  useEffect(() => {
    const unsub = rounded.on("change", (v) => {
      if (displayRef.current) displayRef.current.textContent = String(v);
    });
    if (displayRef.current) {
      displayRef.current.textContent = String(Math.round(motionValue.get()));
    }
    return unsub;
  }, [rounded, motionValue]);

  return (
    <span ref={ref} className={className}>
      <span ref={displayRef}>{reduce ? value : 0}</span>
    </span>
  );
}
