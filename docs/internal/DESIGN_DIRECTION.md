# Design Direction (Internal)

- **Date:** 2026-07-11
- **Phase:** 0 analysis only (no UI implementation)
- **Reference inspected:** `design-references/d2900dedd2bef316ee325370a84a82d6.jpg`

---

## 1. What the reference is

A multi-screen marketing collage for an **“XAGENT” AI Agents WordPress theme**:

- Deep purple marketing frame with large white title
- Floating browser mockups of a SaaS landing page
- Lavender / light-purple gradient hero
- Logo-bar social proof
- Three-column “how it works” cards
- Feature grid with product UI screenshots
- Soft shadows, rounded cards, generous whitespace

It is a **generic AI-agent marketing template**, not an AgentLint product design.

---

## 2. Patterns worth adopting (quality bar only)

| Pattern                                      | Why it helps AgentLint                                     |
| -------------------------------------------- | ---------------------------------------------------------- |
| **Large hero + product mockup as focus**     | Communicates product value in seconds                      |
| **Floating device/browser frames**           | Makes the product feel real and shippable                  |
| **Modular card system**                      | Fits score dimensions, findings, pricing, features         |
| **Clear dual CTAs**                          | Primary action + secondary “how it works”                  |
| **Section rhythm**                           | Hero → explain → steps → features → proof → CTA            |
| **Wide whitespace**                          | Premium developer-tool feel                                |
| **Soft elevation (not heavy skeuomorphism)** | Modern SaaS credibility                                    |
| **Logo / trust row**                         | Later: OKX.AI, x402, X Layer as _integrations_, not awards |

---

## 3. Elements that must not be copied

- XAGENT name, logo, or wordmark
- WordPress theme framing (“AI Agents WordPress Theme Template”)
- Purple-dominant brand system as primary identity
- Circuit-board / neural-net stock illustrations as primary art
- Exact section copy, card titles, or layout grid proportions
- Template badge chrome or decorative orbs used as brand marks
- Any asset that could be recognized as the same commercial template

**Risk (R-019):** Copying too closely creates IP and “generic AI template” perception.

---

## 4. AgentLint visual identity (mandatory)

| Token                      | Role                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| **White / off-white**      | Primary surfaces, cards, page background (light mode default recommended)                    |
| **Charcoal**               | Primary text, dark sections, footer, high-contrast UI chrome                                 |
| **Electric lime**          | Primary brand accent: CTAs, score highlights, focus rings, key metrics                       |
| **Lavender / soft purple** | **Support only**: subtle gradients, secondary glow, chart accents — never the dominant brand |

### Personality

- Modern AI SaaS
- Clean, professional, premium
- Developer-focused
- Credible technical product

### Anti-personas (avoid)

- Generic AI startup purple template
- Cheap crypto landing pages
- Antivirus / shield-heavy security theater
- Excessive cyberpunk neon

---

## 5. Information hierarchy for the product site

Within a few seconds the visitor must understand:

1. **What:** Agent readiness audits for agents, MCP, APIs, ASPs
2. **How:** Deterministic checks + evidence + score + fixes
3. **Proof:** Sample report mockup with score, findings, latency, schema, x402 status
4. **Action:** Run free preview / view sample report / call via API

### Suggested section map (Phase 6)

1. Hero (tagline + primary CTA + product mockup)
2. Problem / why audits fail at launch
3. What AgentLint checks (dimensions as cards)
4. How it works (3 steps)
5. Sample report / score visualization
6. x402 + machine-to-machine paid calls (integration, not campaign)
7. Pricing (0.01 USDT full audit; free preview limits)
8. Limitations (not a pentest)
9. Final CTA

---

## 6. Product UI systems (beyond marketing)

| Surface       | Design notes                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| **Score**     | Large numeral + letter grade + text label; never color-only                                                 |
| **Subscores** | Five modular cards (Reliability, API Correctness, Security Hygiene, Agent Usability, Marketplace Readiness) |
| **Findings**  | Severity chips (critical→info) with evidence blocks; monospace for technical evidence                       |
| **Metrics**   | Latency, samples, success ratio in compact stat row                                                         |
| **x402**      | Clear ready / missing / n/a states                                                                          |
| **Badge**     | Simple SVG: `AgentLint                                                                                      | 92 A` |
| **Forms**     | Quiet chrome, strong labels, safety notice above submit                                                     |

---

## 7. Card system

- 12–16px radius (or design-token equivalent)
- 1px border charcoal/10 on off-white
- Soft shadow only on hover or hero mockups
- Consistent internal padding
- Icon in lime accent circle sparingly (not emoji spam)

---

## 8. Hero hierarchy

```text
[Nav: logo · Product · Docs · Pricing · CTA]
[Eyebrow: Agent readiness platform]
[H1: Test your agent before users do.]
[Sub: Evidence-backed audits for agents, MCP services, APIs, and ASPs.]
[Primary CTA: Run free preview] [Secondary: View sample report]
[Product mockup: report UI with score + findings]
```

Mockup should look like **AgentLint**, not a workflow builder or chatbot admin.

---

## 9. Whitespace and density

- Marketing pages: generous vertical rhythm (similar _feel_ to reference, not same spacing)
- Report pages: denser, scannable, table-friendly
- Avoid filling every gap with gradients or particles

---

## 10. Responsive behavior

| Breakpoint intent | Behavior                                                           |
| ----------------- | ------------------------------------------------------------------ |
| Mobile            | Single column; CTAs full-width; mockup scaled; sticky CTA optional |
| Tablet            | 2-column feature grids                                             |
| Desktop           | Hero split or mockup-forward; max content width ~1120–1200px       |

Touch targets ≥ 44px. No horizontal scroll on forms.

---

## 11. Accessibility considerations

| Risk in reference style          | AgentLint requirement                                                            |
| -------------------------------- | -------------------------------------------------------------------------------- |
| Light text on lavender gradients | Enforce WCAG AA contrast; lime on white needs charcoal text pairing              |
| Color-only severity              | Always include text labels / icons                                               |
| Decorative motion                | `prefers-reduced-motion`                                                         |
| Mockup text too small            | Ensure real report UI is readable; marketing mock can simplify but not illegible |
| Purple-on-purple focus rings     | Use lime or charcoal focus outlines                                              |

Score and grade must be available to screen readers as text.

---

## 12. Adapting reference → AgentLint

| Reference                                | AgentLint adaptation                                            |
| ---------------------------------------- | --------------------------------------------------------------- |
| Purple gradient hero                     | Off-white hero with subtle lime glow or charcoal band           |
| “Build Smarter Workflows with AI Agents” | Readiness / audit messaging                                     |
| Workflow builder screenshots             | Audit report, findings list, score ring                         |
| Customer logos                           | Integration marks (OKX.AI, x402, X Layer) when licensed/allowed |
| Three setup steps                        | Submit endpoint → Deterministic audit → Score + fixes           |
| Blog/feature marketing density           | Shorter, more technical, less lifestyle                         |

---

## 13. Logo status

- **No logo assets** found in repository as of Phase 0.
- Phase 6 should add official logo + favicon once provided.
- Until then: wordmark “AgentLint” in charcoal with lime accent mark (geometric, original — not copied from reference).

---

## 14. Phase 0 / Phase 6 boundary

- Phase 0: analysis only (this document)
- Phase 6: implement UI using these rules
- Do not implement landing page before Phase 6
