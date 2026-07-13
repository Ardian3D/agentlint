"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useState } from "react";

const NAV_LINKS = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#what-we-check", label: "What we check" },
  { href: "/#safety", label: "Safety" },
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const menuId = useId();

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

  return (
    <header className="al-header-glass sticky top-0 z-[var(--al-z-header)]">
      <div className="al-container flex h-14 items-center justify-between gap-4 sm:h-16">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-[var(--al-radius-md)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-dark)]"
          onClick={() => setOpen(false)}
        >
          <Image
            src="/brand/agentlint-logo-mark.png"
            alt="AgentLint logo"
            width={32}
            height={32}
            priority
            className="h-8 w-8"
          />
          <span className="font-[family-name:var(--al-font-display)] text-[0.9375rem] font-bold tracking-tight text-[var(--al-color-charcoal)]">
            AgentLint
          </span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-[var(--al-radius-md)] px-3 py-2 text-[0.875rem] font-medium text-[var(--al-color-charcoal-muted)] transition-colors hover:text-[var(--al-color-charcoal)]"
            >
              {link.label}
            </Link>
          ))}
          <Link href="/audit" className="al-btn al-btn-primary ml-2">
            Audit an API
          </Link>
        </nav>

        <button
          type="button"
          className="al-btn al-btn-secondary px-3 py-2 md:!hidden"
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

      {open ? (
        <div
          id={menuId}
          className="border-t border-[var(--al-color-border)] bg-[var(--al-color-surface)] md:hidden"
        >
          <nav className="al-container flex flex-col gap-1 py-3" aria-label="Mobile">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="block rounded-[var(--al-radius-md)] px-3 py-3 text-sm font-medium text-[var(--al-color-charcoal)] hover:bg-[var(--al-color-surface-muted)]"
                onClick={() => setOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            <Link
              href="/audit"
              className="al-btn al-btn-primary al-btn-full mt-2"
              onClick={() => setOpen(false)}
            >
              Audit an API
            </Link>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
