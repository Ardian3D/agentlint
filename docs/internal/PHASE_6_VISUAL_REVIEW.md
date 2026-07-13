# Phase 6 Visual Review

**Status: Pending product-owner visual review**

This checklist is for product-owner acceptance of the Phase 6 **Visual Product Refinement**. Automated tests may be green; this file remains pending until a human visual pass is completed.

## Screenshots

Local review artifacts (may be gitignored / not committed as binary policy):

| Artifact             | Path                                                      |
| -------------------- | --------------------------------------------------------- |
| Landing desktop 1440 | `artifacts/phase6-visual-review/landing-desktop-1440.png` |
| Landing mobile 390   | `artifacts/phase6-visual-review/landing-mobile-390.png`   |
| Audit form desktop   | `artifacts/phase6-visual-review/audit-form-desktop.png`   |
| Processing page      | `artifacts/phase6-visual-review/processing-page.png`      |
| Completed report     | `artifacts/phase6-visual-review/completed-report.png`     |
| AI failed report     | `artifacts/phase6-visual-review/ai-failed-report.png`     |
| Rejected state       | `artifacts/phase6-visual-review/rejected-state.png`       |
| Timeout state        | `artifacts/phase6-visual-review/timeout-state.png`        |
| Report unavailable   | `artifacts/phase6-visual-review/report-unavailable.png`   |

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

## Owner checklist

### Overall

- [ ] Feels like a professional SaaS product (not a template or cyberpunk demo)
- [ ] Consistent spacing, radius, and type hierarchy across pages
- [ ] Lavender accents used sparingly and elegantly
- [ ] No neon, heavy gradients, or fake terminal theme

### Landing

- [ ] Hero headline strong; CTA clear
- [ ] Trust indicators use product facts only (no fake company logos)
- [ ] How it works / What we check / Safety / Limitations readable
- [ ] Report preview is illustrative, not a public fixture bypass
- [ ] Final CTA works

### Audit form

- [ ] URL field is the primary focus
- [ ] Optional fields feel secondary
- [ ] Consent understandable
- [ ] Helper copy for public / no credentials / no query / path allowed
- [ ] Error state does not break layout

### Processing

- [ ] Status and target hostname clear
- [ ] Step indicator present without fake percentage
- [ ] Rejected / timeout / failed states honest and actionable

### Report

- [ ] Score + grade are the focal point
- [ ] Category breakdown readable
- [ ] Findings grouped; info labeled “Optional improvement”
- [ ] Technical details expandable; findingKey not dominant
- [ ] AI advisory visually separated with “Does not affect score”
- [ ] Copy share link feedback works
- [ ] No internal UUID shown

### Responsive

- [ ] 360 / 390 / 768 / 1024 / 1440 — no horizontal scroll
- [ ] Mobile nav usable

### Accessibility / motion

- [ ] Keyboard and focus rings OK
- [ ] Reduced-motion respected
- [ ] Score not color-only

### Copy

- [ ] No competition / prize / judges language
- [ ] No overclaim (pen-test, guaranteed secure, continuous monitoring)

## Decision

| Field         | Value                                   |
| ------------- | --------------------------------------- |
| Visual review | **Pending product-owner visual review** |
| Phase 7       | **Do not start** until accepted         |

## Sign-off (owner)

| Field    | Value     |
| -------- | --------- |
| Reviewer | _pending_ |
| Date     | _pending_ |
| Decision | _pending_ |
| Notes    | _pending_ |
