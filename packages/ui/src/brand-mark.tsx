import type { CSSProperties } from "react";

type BrandMarkProps = {
  size?: number;
  title?: string;
};

/**
 * Lightweight geometric brand mark for foundation UI.
 * Prefer brand-assets/agentlint-logo-mark.png for final product surfaces.
 */
export function BrandMark({ size = 40, title = "AgentLint" }: BrandMarkProps) {
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: 12,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--al-color-charcoal, #1a1d21)",
    color: "var(--al-color-lime, #b8ff2c)",
    fontWeight: 700,
    fontSize: Math.max(12, Math.round(size * 0.35)),
    letterSpacing: "-0.02em",
    lineHeight: 1,
  };

  return (
    <span style={style} role="img" aria-label={title}>
      AL
    </span>
  );
}
