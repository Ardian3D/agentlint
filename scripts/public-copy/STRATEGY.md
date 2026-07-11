# Public-copy validation strategy

## Goal

Fail builds when public product surfaces contain competition, award, prize, judge, or temporary-campaign language. AgentLint must appear as a permanent production platform.

## Command (target)

```bash
pnpm test:public-copy
```

Phase 0 interim (no monorepo yet):

```bash
node scripts/public-copy/check.mjs
```

## Surfaces to scan (when they exist)

| Path                                              | Notes                                    |
| ------------------------------------------------- | ---------------------------------------- |
| `apps/web/app`                                    | Pages, layouts, metadata                 |
| `apps/web/components`                             | UI copy                                  |
| `apps/web/public`                                 | Static assets with text (SVG, JSON, txt) |
| `docs/public`                                     | Public documentation                     |
| Public sections of `README.md`                    | Entire README treated public until split |
| `brand-assets`                                    | Brand README and text assets             |
| Badge templates                                   | SVG/text templates when present          |
| Public API examples / fixtures labeled public     | When present                             |
| Marketplace listing copy files if stored publicly | When present                             |

## Surfaces to exclude

| Path                                                | Reason                                                                     |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| `docs/internal`                                     | Internal strategy                                                          |
| `reports`                                           | Phase reports                                                              |
| `submission-checklist`                              | Internal submission                                                        |
| `launch-notes/internal`                             | Internal launch                                                            |
| `scripts/public-copy`                               | Dictionary contains forbidden terms by design                              |
| `PRD_AGENTLINT.md` / root PRD                       | Spec document; not a product surface (exclude until public docs published) |
| `design-references`                                 | Third-party visual reference                                               |
| `node_modules`, `.git`, `.next`, `dist`, `coverage` | Dependencies and build outputs                                             |

## Dictionary

`scripts/public-copy/forbidden-terms.json`

- Exact terms (case-insensitive)
- Optional regex phrase patterns
- Expand carefully to avoid false positives (e.g. generic word “prize” is intentionally included as PRD-forbidden)

## Implementation plan

### Phase 0 (done)

- Dictionary file
- Strategy document
- Standalone `check.mjs` runnable with Node
- Scans existing public-ish paths; passes when clean

### Phase 1

- Wire `pnpm test:public-copy` in root `package.json`
- Add to CI alongside lint/typecheck
- Expand include roots as `apps/web` appears

### Ongoing

- Any public string change must keep the check green
- Treat failures as **release-blocking** (PRD §4.4, §26.6)

## False positive policy

If a legitimate technical phrase trips the scanner:

1. Prefer rewording public copy
2. Only then add a narrow allowlist entry with justification in this folder
3. Never allowlist whole directories that ship to production

## Manual complement

Automated scan does not replace human review of screenshots, demo narration, and marketplace form fields that live outside the repo.
