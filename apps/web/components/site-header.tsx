"use client";

import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useState } from "react";

const NAV_LINKS = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#what-we-check", label: "What we check" },
  { href: "/#safety", label: "Safety" },
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuId = useId();
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 8);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`al-header-glass sticky top-0 z-[var(--al-z-header)] transition-all duration-300 ${
        scrolled ? "shadow-[var(--al-shadow-sm)] border-b border-[var(--al-color-border)]" : ""
      }`}
    >
      <div className="al-container flex h-[4.5rem] items-center justify-between gap-4">
        <Link
          href="/"
          className="group flex items-center gap-2.5 rounded-[var(--al-radius-md)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lavender-deep)]"
          onClick={() => setOpen(false)}
        >
          <span className="relative">
            <Image
              src="/brand/agentlint-logo-mark.png"
              alt="AgentLint logo"
              width={36}
              height={36}
              priority
              className="h-9 w-9 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3"
            />
            <span
              className="pointer-events-none absolute inset-0 rounded-full bg-[rgba(124,108,240,0.3)] opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-100"
              aria-hidden="true"
            />
          </span>
          <span className="font-[family-name:var(--al-font-display)] text-[1rem] font-bold tracking-tight text-[var(--al-color-charcoal)]">
            AgentLint
          </span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="relative rounded-full px-3.5 py-2 text-[0.875rem] font-medium text-[var(--al-color-charcoal-muted)] transition-colors hover:text-[var(--al-color-charcoal)]"
            >
              <span className="relative z-[1]">{link.label}</span>
            </Link>
          ))}
          <Link href="/audit" className="al-btn al-btn-primary al-shimmer ml-2">
            Audit an API
          </Link>
        </nav>

        <button
          type="button"
          className="al-btn al-btn-secondary px-3 py-2 md:hidden"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? (
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M4 4l10 10M14 4L4 14"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M3 5h12M3 9h12M3 13h12"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          )}
        </button>
      </div>

      <AnimatePresence>
        {open ? (
          <motion.div
            id={menuId}
            key="mobile-menu"
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={reduce ? undefined : { height: "auto", opacity: 1 }}
            exit={reduce ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-[var(--al-color-border)] bg-white/95 backdrop-blur-xl md:hidden"
          >
            <nav className="al-container flex flex-col gap-1 py-4" aria-label="Mobile">
              {NAV_LINKS.map((link, i) => (
                <motion.div
                  key={link.href}
                  initial={reduce ? false : { opacity: 0, x: -12 }}
                  animate={reduce ? undefined : { opacity: 1, x: 0 }}
                  transition={{ delay: 0.04 * i, duration: 0.25 }}
                >
                  <Link
                    href={link.href}
                    className="block rounded-[var(--al-radius-md)] px-3 py-3 text-sm font-medium text-[var(--al-color-charcoal)] hover:bg-[var(--al-color-surface-muted)]"
                    onClick={() => setOpen(false)}
                  >
                    {link.label}
                  </Link>
                </motion.div>
              ))}
              <Link
                href="/audit"
                className="al-btn al-btn-primary al-btn-full al-shimmer mt-2"
                onClick={() => setOpen(false)}
              >
                Audit an API
              </Link>
            </nav>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  );
}
