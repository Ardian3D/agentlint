# Phase 6 Visual Review

**Status: Pending product-owner visual review**

This checklist is for product-owner acceptance of the Phase 6 **Visual Redesign V3** (composite reference board). Automated tests may be green; this file remains pending until a human visual pass is completed.

## Phase 6 Visual Redesign V3 — Composite Reference Board

### Reference analyzed

- **File:** `design-references/agentlint-ui-reference-board.png`
- **Format:** Single composite image with **9 panels**
- Panel labels are identifiers only (not UI copy)

### Nine panels mapped

| #   | Panel label          | Target route / state              |
| --- | -------------------- | --------------------------------- |
| 1   | landing-desktop-1440 | `/` desktop                       |
| 2   | audit-form-desktop   | `/audit`                          |
| 3   | completed-report     | `/reports/[handle]` completed     |
| 4   | landing-mobile-390   | `/` mobile                        |
| 5   | processing-page      | `/audits/[handle]` processing     |
| 6   | ai-failed-report     | Report with AI failed/unavailable |
| 7   | rejected-state       | Rejected audit terminal state     |
| 8   | timeout-state        | Timed-out audit terminal state    |
| 9   | report-unavailable   | Report not available / error      |

### Pages redesigned

- Landing (desktop + mobile): sharp hero, ReportPreview, trust row, all lower sections, compact footer
- Audit form: two-column form + sidebar (stacks on mobile)
- Processing: ProgressStepper horizontal desktop / stacked mobile
- Report: ScoreRing, CategoryBar, findings list, AI advisory purple accent
- Terminal states: RejectedState, TimeoutState, ErrorState (report unavailable)

### Components created / reused (V3)

SiteHeader, SiteFooter, PageShell, PrimaryButton/SecondaryButton/ButtonLink, StatusBadge, ScoreRing, CategoryBar, ReportPreview, AuditForm, ProgressStepper, Finding list (in ReportView), AI advisory panel (in ReportView), EmptyState / ErrorState / RejectedState / TimeoutState, Copy share button (in ReportView).

### Screenshots (V3)

Local review artifacts:

| Artifact             | Path                                                         |
| -------------------- | ------------------------------------------------------------ |
| Landing desktop 1440 | `artifacts/phase6-visual-review-v3/landing-desktop-1440.png` |
| Landing mobile 390   | `artifacts/phase6-visual-review-v3/landing-mobile-390.png`   |
| Audit form desktop   | `artifacts/phase6-visual-review-v3/audit-form-desktop.png`   |
| Processing page      | `artifacts/phase6-visual-review-v3/processing-page.png`      |
| Completed report     | `artifacts/phase6-visual-review-v3/completed-report.png`     |
| AI failed report     | `artifacts/phase6-visual-review-v3/ai-failed-report.png`     |
| Rejected state       | `artifacts/phase6-visual-review-v3/rejected-state.png`       |
| Timeout state        | `artifacts/phase6-visual-review-v3/timeout-state.png`        |
| Report unavailable   | `artifacts/phase6-visual-review-v3/report-unavailable.png`   |

Generate with:

```bash
pnpm --filter @agentlint/web exec playwright test e2e/visual-review.spec.ts
```

Mock presentation routes (no live API, noindex):

- `/visual-review/completed-report`
- `/visual-review/ai-failed`
- `/visual-review/rejected`
- `/visual-review/timeout`
- `/visual-review/processing`

### Known visual differences vs reference board

- Reference board is illustrative; product copy and real findings structure may differ slightly
- Processing steps are approximate (backend has no sub-step status enum)
- Live reports use real engine category scores (not the illustrative preview numbers only)
- Footer and secondary sections follow product completeness over board first-fold crop

### Product-owner review

**Pending** — do not treat V3 as closed until owner checklist below is signed off.

---

## Owner checklist

### Overall

- [ ] Feels like a professional technical SaaS product (not a template or cyberpunk demo)
- [ ] Consistent spacing, radius, and type hierarchy across pages
- [ ] Lime primary accent; purple only on AI advisory
- [ ] No neon, heavy gradients, marquee, or fake terminal theme
- [ ] No giant blank viewport between hero and next section

### Landing

- [ ] Hero headline sharp (no blur): “Audit public APIs before agents depend on them.”
- [ ] Primary + secondary CTA clear
- [ ] Report preview on the right (desktop) / below copy (mobile)
- [ ] Trust feature row compact under hero
- [ ] How it works / What we check / Safety / Limitations / final CTA / footer present
- [ ] Desktop nav without hamburger; mobile hamburger without desktop links

### Audit form

- [ ] URL field is the primary focus
- [ ] Optional fields feel secondary
- [ ] Consent compact and understandable
- [ ] Helper sidebar (desktop) / under form (mobile)
- [ ] Error state does not break layout

### Processing

- [ ] Status and target hostname clear
- [ ] ProgressStepper present without fake percentage
- [ ] Current step uses lime accent
- [ ] Rejected / timeout / failed states honest and actionable

### Report

- [ ] Score + grade are the focal point (text, not color alone)
- [ ] Category bars readable
- [ ] Findings grouped; info labeled “Optional improvement”
- [ ] Technical details expandable; findingKey not dominant
- [ ] AI advisory: “AI advisory — does not affect score”
- [ ] AI failed does not hide deterministic score/findings
- [ ] Copy share link feedback works
- [ ] No internal UUID shown

### Responsive

- [ ] 360 / 390 / 768 / 1024 / 1440 — no horizontal scroll
- [ ] Long URLs wrap safely
- [ ] Footer proportional

### Accessibility

- [ ] Keyboard navigation works
- [ ] Focus visible
- [ ] Form labels associated
- [ ] Mobile menu Escape closes
