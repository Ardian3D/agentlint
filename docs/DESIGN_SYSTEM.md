# AgentLint Design System

- **Phase:** 6 — Visual Product Refinement
- **Scope:** Public web product (`apps/web`)
- **Status:** Implemented; product-owner visual review pending

## 1. Visual direction

AgentLint should feel like a **professional SaaS readiness product**:

- Clean light interface (white / off-white)
- Elegant lavender / lilac accents
- Strong text contrast on charcoal
- Soft borders, subtle shadows, modern radii
- Generous whitespace and clear section rhythm
- Technical but approachable copy

**Not:**

- Cyberpunk / neon
- Heavy gradients on every surface
- Fake terminal aesthetic as the main theme
- Generic AI template look
- Crowded developer-dashboard chrome

**Soft gradients only for:** hero glow, background accent, score highlight, decorative blur.

**Reference inspiration** (layout, spacing, hierarchy — not raw copy):

- `design-references/d2900dedd2bef316ee325370a84a82d6.jpg`

## 2. Color tokens

Defined in `packages/ui/src/tokens.css` and mirrored in `packages/ui/src/tokens.ts`.

| Token                       | Value                 | Use                                       |
| --------------------------- | --------------------- | ----------------------------------------- |
| `--al-color-off-white`      | `#f7f8f5`             | Page background                           |
| `--al-color-white`          | `#ffffff`             | Cards, surfaces                           |
| `--al-color-charcoal`       | `#1a1d21`             | Primary text, primary buttons, score card |
| `--al-color-charcoal-muted` | `#4b5563`             | Body secondary                            |
| `--al-color-charcoal-soft`  | `#6b7280`             | Captions, metadata                        |
| `--al-color-lavender`       | `#c4b5fd`             | Soft accent                               |
| `--al-color-lavender-deep`  | `#8b7cf6`             | Focus rings, labels, active states        |
| `--al-color-lavender-soft`  | `#ede9fe`             | Soft fills, AI advisory surface           |
| `--al-color-lilac`          | `#a78bfa`             | Secondary accent                          |
| `--al-color-lime`           | `#b8ff2c`             | Sparse CTA accent                         |
| `--al-color-border`         | `rgba(26,29,33,0.1)`  | Default borders                           |
| `--al-color-border-strong`  | `rgba(26,29,33,0.16)` | Inputs, stronger dividers                 |
| `--al-color-surface-muted`  | `#f3f4f1`             | Nested surfaces                           |
| Danger / warning / success  | see tokens            | Semantic states only                      |

## 3. Typography

| Role    | Token / size                         | Notes                    |
| ------- | ------------------------------------ | ------------------------ |
| Hero    | `--al-text-hero` ≈ 36–68px (`clamp`) | Strong, tight tracking   |
| H1      | `--al-text-h1`                       | Page titles              |
| H2      | `--al-text-h2`                       | Section titles           |
| Body    | `--al-text-body` ≈ 17px              | Comfortable reading      |
| Small   | `--al-text-sm`                       | Forms, secondary         |
| Caption | `--al-text-xs`                       | Metadata, technical keys |

Font stack: system UI (`Segoe UI`, system-ui, sans-serif). Mono for finding keys only inside expandable technical details.

Max comfortable copy width: ~60–70 characters (`max-w-lg` / `max-w-xl` patterns).

## 4. Spacing

Scale: 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48 / 64 / 80 / 96 px via `--al-space-*`.

Section vertical rhythm: `py-16 sm:py-20` for major sections; denser forms use `space-y-4`–`space-y-6`.

## 5. Radius

| Token  | Value | Use                 |
| ------ | ----- | ------------------- |
| `sm`   | 8px   | Small chips         |
| `md`   | 12px  | Inputs, list rows   |
| `lg`   | 16px  | Cards               |
| `xl`   | 20px  | Soft elevated cards |
| `2xl`  | 24px  | Large panels        |
| `full` | pill  | Buttons, badges     |

## 6. Shadows

Very subtle elevation only:

- `xs` / `sm` — default cards
- `md` — soft elevated cards, score card
- `lg` — rare emphasis
- `glow` — lavender ambient (hero only)

## 7. Layout / containers

| Class              | Max width  |
| ------------------ | ---------- |
| `.al-container`    | 72rem (xl) |
| `.al-container-lg` | 64rem      |
| `.al-container-md` | 48rem      |
| `.al-container-sm` | 40rem      |

Horizontal padding: `clamp(1.25rem, 4vw, 2rem)`.

## 8. Components

Reusable building blocks under `apps/web/components/`:

| Component                                          | Path                     | Role                             |
| -------------------------------------------------- | ------------------------ | -------------------------------- |
| `PageShell`                                        | `page-shell.tsx`         | Header + main + footer           |
| `SiteHeader`                                       | `site-header.tsx`        | Sticky glass nav + mobile menu   |
| `SiteFooter`                                       | `site-footer.tsx`        | Product/trust links + disclaimer |
| `Container`                                        | `ui/container.tsx`       | Width variants                   |
| `SectionHeading`                                   | `ui/section-heading.tsx` | Label + title + lead             |
| `PrimaryButton` / `SecondaryButton` / `ButtonLink` | `ui/buttons.tsx`         | Actions                          |
| `Badge`                                            | `ui/badge.tsx`           | Status / labels                  |
| `FeatureCard`                                      | `ui/feature-card.tsx`    | How-it-works / checks            |
| `ScoreCard` / `PreviewScoreCard`                   | `ui/score-card.tsx`      | Score focal point                |
| `StatusBadge`                                      | `ui/status-badge.tsx`    | Audit lifecycle                  |
| `TrustBanner`                                      | `ui/trust-banner.tsx`    | Product facts (no fake logos)    |
| `EmptyState` / `ErrorState` / `LoadingState`       | `ui/empty-state.tsx`     | Terminal UX states               |
| `AuditForm`                                        | `audit-form.tsx`         | Create audit                     |
| `StatusPoller`                                     | `status-poller.tsx`      | Processing steps (no fake %)     |
| `ReportView`                                       | `report-view.tsx`        | Score, findings, AI, share       |

Utility classes live in `apps/web/app/globals.css` (`.al-btn*`, `.al-card*`, `.al-input*`, `.al-badge*`, motion, header glass, hero glow).

## 9. Responsive rules

Validated breakpoints: **360, 390, 768, 1024, 1440**.

Rules:

- No horizontal scroll
- Stack grids on small screens
- Break long URLs (`break-all`)
- Touch-friendly targets (buttons ≥ ~44px via padding)
- Avoid desktop-only tables for findings
- Mobile nav: hamburger + Escape to close + body scroll lock

## 10. Accessibility

- Semantic landmarks: skip link, `header`, `main#main-content`, `footer`, `nav`
- Visible `:focus-visible` ring (lavender deep)
- Form labels + `aria-invalid` / `aria-describedby` for errors
- `role="alert"` for form errors; `aria-live` for status/loading
- Score/grade always include text (never color alone)
- Decorative icons `aria-hidden`
- No `dangerouslySetInnerHTML`
- Keyboard: tab order, Escape closes mobile menu

## 11. Motion

Minimal:

- Fade/slide-in on hero (`.al-animate-in`)
- Soft pulse for in-progress status (`.al-pulse`)
- Button active press feedback

All gated by:

```css
@media (prefers-reduced-motion: reduce) { ... }
```

No parallax, no looping decorative loops that distract.

## 12. Copy rules

**Use:** passive audit, deterministic checks, public API readiness, optional AI guidance, actionable findings.

**Do not use (public surfaces):** hackathon, competition, submission, judges, prize, bounty, award.

**Do not claim:** full security audit, penetration testing, guaranteed secure, continuous monitoring, complete vulnerability detection.

AI section must stay visually and verbally separated:

> **AI advisory — does not affect score**

Info findings: **Optional improvement**.

## 13. Routes redesigned

| Route                         | Notes                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `/`                           | Full landing sections                                                          |
| `/audit`                      | Form hierarchy + helper cards                                                  |
| `/audits/[publicHandle]`      | Step indicator, honest terminal states                                         |
| `/reports/[publicHandle]`     | Score-first report layout                                                      |
| `error.tsx` / `not-found.tsx` | Safe recovery CTAs                                                             |
| `/visual-review/[state]`      | **Presentation-only** mock for screenshots (noindex; not a public fixture API) |

## 14. Related docs

- `docs/internal/DESIGN_DIRECTION.md` — Phase 0 reference analysis
- `docs/internal/PHASE_6_VISUAL_REVIEW.md` — owner review checklist
- `docs/WEB_PRODUCT.md` — product behavior (unchanged by visual pass)
- `reports/PHASE_6_REPORT.md` — Phase 6 closure + visual refinement section
