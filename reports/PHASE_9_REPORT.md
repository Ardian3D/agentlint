# Phase 9 Report: Hardening and Production Deployment

## 1. Phase Status

| Field                       | Value                                                                         |
| --------------------------- | ----------------------------------------------------------------------------- |
| **Status**                  | **Phase 9-D staging preparation complete** — **Phase 9 overall not ACCEPTED** |
| **Started**                 | 2026-07-16                                                                    |
| **Phase 8 baseline source** | `dfd0894334282e2f21109ee77000c87f270144a8`                                    |
| **Phase 8 docs sign-off**   | `b1f392a871ccfdb0bc584b1486bf7bdc69bfd163`                                    |
| **Phase 9 planning**        | `c341e9acd384d9c5082051f36a8839c30315b3fb`                                    |
| **Phase 9-B packaging**     | `799b0944ab698392e888c211b024f4bb0596e1af`                                    |
| **Phase 9-C hardening**     | `787382b1e9e4229fd3d0b8b536c153bb15b044a3`                                    |
| **Phase 9-C closure**       | `ea7aa65b817674bf520b55352c3e0c5ca4bc8649`                                    |
| **Phase 9-D staging prep**  | See commit `ops: prepare staging deployment workflow`                         |
| **Actual staging deploy**   | **Not performed**                                                             |
| **Deployment**              | **Not performed**                                                             |
| **Push / remote**           | **None** (product owner must push)                                            |
| **Live payment**            | **None**                                                                      |
| **Live provider call**      | **None**                                                                      |

Do not mark Phase 9 ACCEPTED until PRD acceptance criteria and launch checklist complete.

### Phase 9-D verdict

**Staging preparation complete** (bundle + operator runbooks + offline validation tools).

- Actual staging deployment **not** performed
- Product owner must perform GitHub push, hosting provision, secret entry, and deployment
- Remaining launch blockers: see §11 / launch checklist (R-033 evidence, R-036 residual, R-037 legal, real staging smoke)
- Phase 9 overall **not ACCEPTED**

## 2. Phase 9-C status (Dependency and Supply-Chain Security Audit)

| Item                     | Status                                                                            |
| ------------------------ | --------------------------------------------------------------------------------- |
| Dependency inventory     | **PASS** — `docs/internal/DEPENDENCY_AUDIT.md`                                    |
| `pnpm audit`             | **PASS** — 0 critical / 0 high; 3 moderate residual documented                    |
| Runtime image Trivy scan | **PASS** — fresh DB; 0 app-layer C/H; OS residual temporarily accepted (R-036)    |
| Base image review        | **PASS** — Node 22.17.1 bookworm-slim; apt upgrade + npm stripped                 |
| Lockfile integrity       | **PASS** — frozen lockfile install; integrity hashes; no git deps                 |
| License review           | **PASS** (documented) — R-037 OPEN for PO/legal; not a 9-C CVE blocker            |
| SBOM (dep trees)         | **PASS** — `reports/sbom/*-deps.cdx.json`                                         |
| SBOM (images)            | **PASS** — `reports/sbom/{api,web,migrate}.cdx.json` + `*-image.cdx.json` aliases |
| Secret scan              | **PASS** — review=0; cleanImages=3                                                |
| Regression suite         | **PASS** — lint/typecheck/test/security/architecture/operations/public-copy/build |
| Packaging validate       | **PASS** — 24/24                                                                  |
| Phase 9 ACCEPTED         | **No**                                                                            |

### Phase 9-C verdict

**PASS**

App-layer high/critical closed; final images rebuilt from `787382b1…` and scanned with Trivy DB updated 2026-07-15 (downloaded 2026-07-16). Zero application-library critical/high. Distro-unfixed OS critical/high remain with temporary acceptance (reachability, compensating controls, owner, expiration 2026-10-16). Full Docker-backed regression and packaging validation green.

## 3. Final image digests

| Image                         | Image ID                                                                  |
| ----------------------------- | ------------------------------------------------------------------------- |
| `agentlint-api:packaging`     | `sha256:dd1507f212091942d1b93517cceadafb40ab7e73c6c7da25f08be5bd39219764` |
| `agentlint-web:packaging`     | `sha256:d4895e41fa0f2cb3dfc5d2378d6e2c6ee72128c5bad7a93dd3638fd5e1e342ab` |
| `agentlint-migrate:packaging` | `sha256:f92e6251f0d93fe733f3755c636bcb947fc1dc31aa442429d5e2dd205072f8eb` |

Runtime user: `agentlint` (uid 10001). Source rebuild SHA: `787382b1e9e4229fd3d0b8b536c153bb15b044a3`.

## 4. Trivy results (final)

| Scanner         | `aquasec/trivy:0.72.0` |
| --------------- | ---------------------- |
| DB UpdatedAt    | 2026-07-15T19:04:37Z   |
| DB DownloadedAt | 2026-07-16T00:03:26Z   |
| OS              | Debian 12.15           |

| Image   | Critical | High | Medium | App C/H | OS C/H |
| ------- | -------- | ---- | ------ | ------- | ------ |
| api     | 4        | 17   | 57     | **0**   | 21     |
| web     | 4        | 17   | 57     | **0**   | 21     |
| migrate | 4        | 17   | 57     | **0**   | 21     |

All OS C/H have `FixedVersion: null`. `apt-get upgrade` simulation: 0 packages upgradable. Temporary acceptance documented in DEPENDENCY_AUDIT / R-036.

## 5. Remediation applied in 9-C

| Change         | Detail                                                           |
| -------------- | ---------------------------------------------------------------- |
| `drizzle-orm`  | Direct deps `^0.45.2` — closes GHSA-gpj5-g38j-94v9               |
| `ws`           | Workspace override → 8.21.1                                      |
| Docker runtime | `apt-get upgrade` + remove npm/corepack                          |
| Scripts        | supply-chain SBOM / scan / secret-scan                           |
| Docs           | DEPENDENCY_AUDIT, SBOM, THIRD_PARTY_NOTICES, risks, plan, report |

## 6. Moderate residual (npm)

| Package            | Path                | Decision                              | Expire     |
| ------------------ | ------------------- | ------------------------------------- | ---------- |
| esbuild ≤0.24.2    | dev drizzle-kit     | Accept temporary (dev-only)           | 2026-10-16 |
| postcss &lt;8.5.10 | next pin            | Monitor Next                          | 2026-10-16 |
| uuid &lt;11.1.1    | MetaMask connectors | Accept temporary (API surface unused) | 2026-10-16 |

## 7. SBOM artifacts

| Path                                                       | Notes             |
| ---------------------------------------------------------- | ----------------- |
| `reports/sbom/api-deps.cdx.json`                           | 121 components    |
| `reports/sbom/web-deps.cdx.json`                           | 426 components    |
| `reports/sbom/migrate-deps.cdx.json`                       | 15 components     |
| `reports/sbom/workspace-deps.cdx.json`                     | 495 components    |
| `reports/sbom/api.cdx.json` / `api-image.cdx.json`         | 227 components    |
| `reports/sbom/web.cdx.json` / `web-image.cdx.json`         | 110 components    |
| `reports/sbom/migrate.cdx.json` / `migrate-image.cdx.json` | 112 components    |
| `reports/sbom/index.json`                                  | checksum index    |
| `reports/sbom/licenses-inventory.json`                     | license inventory |

## 8. Secret scan

- Command: `pnpm supply-chain:secret-scan`
- Result: **review=0**; cleanImages=3
- Images: no `.env`, no `.git`, no npm tree; non-root

## 9. Validation evidence (closure)

| Command                          | Result                                                          |
| -------------------------------- | --------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | **PASS**                                                        |
| `pnpm audit`                     | 0 high/critical / 3 moderate                                    |
| `pnpm lint`                      | **PASS**                                                        |
| `pnpm typecheck`                 | **PASS**                                                        |
| `pnpm test`                      | **PASS**                                                        |
| `pnpm test:security`             | **PASS**                                                        |
| `pnpm test:architecture`         | **PASS**                                                        |
| `pnpm test:operations`           | **PASS**                                                        |
| `pnpm test:public-copy`          | **PASS**                                                        |
| `pnpm format:check`              | **PASS** (with `.prettierignore` for lockfile + generated SBOM) |
| `pnpm build`                     | **PASS**                                                        |
| `pnpm packaging:validate`        | **PASS** 24/24                                                  |
| `pnpm packaging:build`           | **PASS**                                                        |
| `pnpm supply-chain:scan-images`  | **PASS** (scans written)                                        |

## 10. License review (R-037)

| Item                                       | Status                    |
| ------------------------------------------ | ------------------------- |
| `ua-parser-js` AGPL via RainbowKit         | Documented; PO/legal open |
| MetaMask Unknown metadata                  | Documented; PO/legal open |
| sharp win32 dual                           | Host/dev; documented      |
| Blocks Phase 9-C?                          | **No**                    |
| Blocks commercial redistribution / launch? | **Yes until PO/legal**    |

## 11. Remaining blockers (post 9-D)

| ID             | Issue                                          | Severity                                                   |
| -------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| R-036 residual | Distro-unfixed OS CVEs in bookworm-slim        | Temporary accept until 2026-10-16 / DSA                    |
| R-037          | AGPL/unknown license legal review              | Open compliance (**blocks final launch**; staging allowed) |
| B5             | Staging/production URLs / TLS / host provision | Product-owner deploy                                       |
| B6             | A2MCP paid call in production                  | Expected                                                   |
| R-033          | Staging restart/recovery under load            | Plan ready; **not executed**                               |
| —              | Product-owner GitHub push                      | Required for remote CI/hosting                             |
| —              | Actual staging deploy + live smoke             | Product-owner                                              |
| —              | Phase 9 acceptance / release tag               | **Not done**                                               |

## 12. Phase 9-D deliverables

| Deliverable                         | Location                                               |
| ----------------------------------- | ------------------------------------------------------ |
| Staging topology + runbook          | `docs/internal/PHASE_9_STAGING_PREP.md`                |
| Staging env template                | `.env.staging.example`                                 |
| Config validation                   | `pnpm staging:config:check`                            |
| Staging smoke                       | `pnpm staging:smoke`                                   |
| Offline tests                       | `pnpm test:staging` / `scripts/staging/check.test.mjs` |
| Deploy order / domain / data guides | `docs/DEPLOYMENT.md`, STAGING_PREP §§5–7               |
| Launch checklist                    | `docs/internal/PHASE_9_LAUNCH_CHECKLIST.md`            |

## 13. Explicit non-actions (9-D)

- No deployment performed
- No git push / remote configured
- No cloud resources created
- No real secrets entered or printed
- No live payment / wallet signature
- No live DeepSeek call
- No release tag
- Phase 9 **not** ACCEPTED
