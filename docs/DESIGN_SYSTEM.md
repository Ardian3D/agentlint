# AgentLint Design System

- **Phase:** 6 — Visual Redesign V3 (Composite Reference Board)
- **Scope:** Public web product (`apps/web`) only — no backend/API changes
- **Status:** Implemented; product-owner visual review pending
- **Primary reference:** `design-references/agentlint-ui-reference-board.png`

## 1. Visual direction

AgentLint should feel like a **modern technical SaaS readiness product**:

- Warm off-white background (`#F7F8F5`)
- Strong black / charcoal typography
- Lime green as the primary brand accent
- Very subtle borders and soft shadows on focal surfaces only
- Minimal gradients and decorative elements
- Generous but controlled whitespace
- Editorial hierarchy, compact navigation
- Clear product-focused layouts

**Not:**

- Ambient purple glow
- Blurry headline animations
- Gradient-heavy score cards
- Marquee tickers
- Excessive pills or cards-for-everything
- Giant empty sections or huge footers
- Desktop navbar with hamburger at the same time
- Fake terminal aesthetic
- Generic AI template look

**Purple** is reserved for a small AI advisory accent only.

## 2. Color tokens

Defined in `packages/ui/src/tokens.css` (semantic aliases included).

| Token / alias                                    | Value     | Use                          |
| ------------------------------------------------ | --------- | ---------------------------- |
| `--background` / `--al-color-off-white`          | `#F7F8F5` | Page background              |
| `--surface` / `--al-color-surface`               | `#FFFFFF` | Cards, surfaces              |
| `--surface-subtle` / `--al-color-surface-muted`  | `#F2F4F0` | Nested surfaces              |
| `--text-primary` / `--al-color-charcoal`         | `#111315` | Primary text                 |
| `--text-secondary` / `--al-color-charcoal-muted` | `#667085` | Body secondary               |
| `--border` / `--al-color-border`                 | `#E4E7EC` | Default borders              |
| `--accent` / `--al-color-lime`                   | `#B7E532` | Primary brand accent         |
| `--accent-hover` / `--al-color-lime-strong`      | `#A4D021` | Hover accent                 |
| `--accent-dark` / `--al-color-lime-dark`         | `#26330F` | Lime-on-text / focus         |
| `--ai-accent` / `--al-color-lavender-deep`       | `#6D5BD0` | AI advisory only             |
| `--danger`                                       | `#D92D20` | Errors                       |
| `--warning`                                      | `#E87916` | Warning / timeout / rejected |

## 3. Typography

| Role            | Token / size                         | Notes               |
| --------------- | ------------------------------------ | ------------------- |
| Hero            | `--al-text-hero` ≈ 36–60px (`clamp`) | Sharp, no blur      |
| H1              | `--al-text-h1`                       | Page titles         |
| H2              | `--al-text-h2`                       | Section titles      |
| Body            | `--al-text-body`                     | Comfortable reading |
| Small / caption | `--al-text-sm` / `--al-text-xs`      | Forms, metadata     |

Font stack: Geist / system UI for body; display stack for headlines. Mono only for expandable technical finding keys.

Minimal uppercase labels; no excessive letter-spacing.

## 4. Spacing & radius

Spacing via `--al-space-*` (4–96px scale). Section rhythm: `py-14 sm:py-20` for major sections (no giant blank viewports).

| Token | Value | Use             |
| ----- | ----- | --------------- |
| `sm`  | 8px   | Small chips     |
| `md`  | 12px  | Inputs, buttons |
| `lg`  | 14px  | List rows       |
| `xl`  | 16px  | Cards           |
| `2xl` | 20px  | Large panels    |

## 5. Shadows

Soft elevation only on focal surfaces:

- `xs` / `sm` — default cards
- `md` — elevated report / form surfaces
- `lg` — rare emphasis
- `glow` disabled for V3 (`none`); lime CTA may use soft lime shadow only

## 6. Layout / containers

| Class              | Max width  |
| ------------------ | ---------- |
| `.al-container`    | 72rem (xl) |
| `.al-container-lg` | 64rem      |
| `.al-container-md` | 48rem      |
| `.al-container-sm` | 40rem      |

Horizontal padding: `clamp(1.25rem, 4vw, 2rem)`.

## 7. Components

Reusable blocks under `apps/web/components/` (only where reused):

| Component                                                                       | Path                            | Role                                                                                      |
| ------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------- |
| `PageShell`                                                                     | `page-shell.tsx`                | Header + main + footer                                                                    |
| `SiteHeader`                                                                    | `site-header.tsx`               | Compact nav; desktop links; mobile hamburger; contextual wallet CTA on paid `/audit` only |
| `ContextualWalletControl`                                                       | `contextual-wallet-control.tsx` | RainbowKit connect / switch / account for paid mode navbar                                |
| `Web3Providers`                                                                 | `web3-providers.tsx`            | wagmi + RainbowKit + react-query boundary (SSR-safe)                                      |
| `SiteFooter`                                                                    | `site-footer.tsx`               | Compact product footer                                                                    |
| `SectionHeading`                                                                | `ui/section-heading.tsx`        | Label + title + lead                                                                      |
| `PrimaryButton` / `SecondaryButton` / `ButtonLink`                              | `ui/buttons.tsx`                | Actions                                                                                   |
| `Badge`                                                                         | `ui/badge.tsx`                  | Status / labels                                                                           |
| `ScoreRing`                                                                     | `ui/score-ring.tsx`             | Deterministic score + grade as text                                                       |
| `CategoryBar`                                                                   | `ui/category-bar.tsx`           | Category breakdown bars                                                                   |
| `ReportPreview`                                                                 | `ui/report-preview.tsx`         | Landing / example report preview                                                          |
| `ProgressStepper`                                                               | `ui/progress-stepper.tsx`       | Processing steps (no fake %)                                                              |
| `StatusBadge`                                                                   | `ui/status-badge.tsx`           | Audit lifecycle                                                                           |
| `EmptyState` / `ErrorState` / `LoadingState` / `RejectedState` / `TimeoutState` | `ui/empty-state.tsx`            | Terminal UX states                                                                        |
| `AuditForm`                                                                     | `audit-form.tsx`                | Create audit                                                                              |
| `StatusPoller`                                                                  | `status-poller.tsx`             | Processing + terminal routing                                                             |
| `ReportView`                                                                    | `report-view.tsx`               | Score, findings, AI, share                                                                |

Utility classes: `apps/web/app/globals.css` (`.al-btn*`, `.al-card*`, `.al-input*`, `.al-badge*`).

## 8. Responsive rules

Validated breakpoints: **360, 390, 768, 1024, 1440**.

- No horizontal overflow
- No empty blank viewport between hero and next section
- No accidental large `min-height: 100vh` on ordinary sections
- Desktop: primary nav visible, hamburger hidden
- Mobile: hamburger visible, desktop nav hidden
- Long URLs wrap safely (`break-all`)
- Sidebar (audit form helpers) stacks under form on small screens

## 9. Accessibility

- Semantic landmarks: skip link, `header`, `main#main-content`, `footer`, `nav`
- Visible `:focus-visible` ring (lime-dark)
- Form labels + `aria-invalid` / `aria-describedby`
- `role="alert"` for form errors; `aria-live` for status/loading
- Score/grade always include text (never color alone)
- Accessible mobile menu (Escape, `aria-expanded`, body scroll lock)
- No `dangerouslySetInnerHTML`
- `prefers-reduced-motion` respected

## 10. Copy rules

**Use:** passive audit, deterministic checks, public API readiness, optional AI guidance, actionable findings.

**Do not use (public surfaces):** hackathon, competition, submission, judges, prize, bounty, award.

AI section label:

> **AI advisory — does not affect score**

Info findings: **Optional improvement**.

Hero direction:

> Audit public APIs before agents depend on them.

## 11. Routes redesigned (V3)

| Route                     | Reference panel                                   | Notes                                                  |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------ |
| `/`                       | landing-desktop-1440 / landing-mobile-390         | Two-column hero + ReportPreview; all sections retained |
| `/audit`                  | audit-form-desktop                                | Form left, helpers right; stack on mobile              |
| `/audits/[publicHandle]`  | processing / rejected / timeout                   | ProgressStepper; EmptyState variants                   |
| `/reports/[publicHandle]` | completed-report / ai-failed / report-unavailable | ScoreRing, CategoryBar, AI panel                       |
| `/visual-review/[state]`  | all mock states                                   | Presentation-only, noindex                             |

## 12. Related docs

- `docs/internal/PHASE_6_VISUAL_REVIEW.md` — owner checklist + V3 screenshots
- `docs/WEB_PRODUCT.md` — product behavior (unchanged by visual pass)
- `reports/PHASE_6_REPORT.md` — Phase 6 closure + Visual Redesign V3 section
