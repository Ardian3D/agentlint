import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "accent" | "secondary" | "ghost";
type Size = "md" | "lg";

const variantClass: Record<Variant, string> = {
  primary: "al-btn-primary",
  accent: "al-btn-accent",
  secondary: "al-btn-secondary",
  ghost: "al-btn-ghost",
};

function classes(variant: Variant, size: Size, fullWidth: boolean, className: string) {
  return [
    "al-btn",
    variantClass[variant],
    size === "lg" ? "al-btn-lg" : "",
    fullWidth ? "al-btn-full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export function PrimaryButton({
  children,
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
}) {
  return (
    <button type="button" className={classes(variant, size, fullWidth, className)} {...props}>
      {children}
    </button>
  );
}

export function SecondaryButton(
  props: ButtonHTMLAttributes<HTMLButtonElement> & {
    children: ReactNode;
    size?: Size;
    fullWidth?: boolean;
  },
) {
  return <PrimaryButton variant="secondary" {...props} />;
}

export function ButtonLink({
  href,
  children,
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
  className?: string;
}) {
  const isHash = href.startsWith("#");
  const cls = classes(variant, size, fullWidth, className);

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
