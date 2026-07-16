# Third-Party Notices

This file summarizes open-source software used by AgentLint production
dependencies. It is **not** a legal opinion. Product-owner / counsel should
review flagged items before commercial redistribution.

## Dominant licenses (workspace inventory)

Generated from `pnpm licenses list` (full monorepo install, including dev).
Approximate counts at Phase 9-C audit:

| License                     | Approx. packages |
| --------------------------- | ---------------- |
| MIT                         | majority         |
| Apache-2.0                  | common           |
| ISC                         | common           |
| BSD-2-Clause / BSD-3-Clause | common           |
| MPL-2.0                     | few              |
| BlueOak-1.0.0               | few              |
| Dual MIT/Apache             | few              |

Full machine-readable inventory: `reports/sbom/licenses-inventory.json` (when
generated).

## Items requiring product-owner / legal review

| Package                    | License reported                            | Path (reconfirmed 2026-07-16)                      | Notes                                                                                             |
| -------------------------- | ------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `ua-parser-js@2.0.10`      | AGPL-3.0-or-later                           | web → `@rainbow-me/rainbowkit` → ua-parser-js      | Transitive; **strong copyleft**. Confirm browser bundling obligations or replace RainbowKit path. |
| `@img/sharp-win32-x64`     | Apache-2.0 AND LGPL-3.0-or-later            | web → next → sharp (win32 optional native)         | **Dev/build host** concern more than Linux runtime images.                                        |
| `@metamask/*` SDK packages | License metadata **Unknown** in pnpm report | web → rainbowkit → wagmi connectors → MetaMask SDK | Wallet connector path on web; verify upstream LICENSE files before distribution.                  |

**Legal status:** product-owner / counsel review still **required** before commercial redistribution.
**Phase 9-C:** documented evidence only — no legal conclusion.

## Production runtime images

Runtime containers execute compiled Node applications with production
`node_modules` only (API/migrate) or Next.js standalone output (web). Dev-only
tooling (ESLint, Vitest, Playwright, drizzle-kit) is not intended to ship in
runtime stages.

## Attribution

Many MIT/BSD packages require retention of copyright notices in distributions.
When shipping a binary/container release externally, retain this file and the
generated license inventory with the release artifacts.

## Non-goals

- This document does not grant additional rights beyond each package’s license.
- This document does not assert compliance for all jurisdictions.
