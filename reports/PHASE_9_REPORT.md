# Phase 9 Report: Hardening and Production Deployment

## 1. Phase Status

| Field                       | Value                                                                    |
| --------------------------- | ------------------------------------------------------------------------ |
| **Status**                  | **Phase 9-C dependency audit BLOCKED** — **Phase 9 not ACCEPTED**        |
| **Started**                 | 2026-07-16                                                               |
| **Phase 8 baseline source** | `dfd0894334282e2f21109ee77000c87f270144a8`                               |
| **Phase 8 docs sign-off**   | `b1f392a871ccfdb0bc584b1486bf7bdc69bfd163`                               |
| **Phase 9 planning**        | `c341e9acd384d9c5082051f36a8839c30315b3fb`                               |
| **Phase 9-B packaging**     | `799b0944ab698392e888c211b024f4bb0596e1af`                               |
| **Phase 9-C hardening**     | Commit message `chore: harden production dependencies` (this workstream) |
| **Deployment**              | **Not performed**                                                        |
| **Push / remote**           | **None**                                                                 |
| **Live payment**            | **None**                                                                 |
| **Live provider call**      | **None**                                                                 |

Do not mark Phase 9 ACCEPTED until PRD acceptance criteria and launch checklist complete.

## 2. Phase 9-C status (Dependency and Supply-Chain Security Audit)

| Item                     | Status                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| Dependency inventory     | **PASS** — `docs/internal/DEPENDENCY_AUDIT.md`                                                 |
| `pnpm audit`             | **PASS** — 0 critical / 0 high after remediation; 3 moderate residual documented               |
| Runtime image Trivy scan | **BLOCKED** — Docker Desktop engine HTTP 500; final three-image clearance not completed        |
| Base image review        | **PASS** (policy) — Node 22.17.1 bookworm-slim; apt upgrade + npm stripped from runtime        |
| Lockfile integrity       | **PASS** — frozen lockfile install; integrity hashes present; no git/file URL deps             |
| License review           | **PASS** (documented) — inventory + `THIRD_PARTY_NOTICES.md` (AGPL/unknown for PO/legal)       |
| SBOM (dep trees)         | **PASS** — `reports/sbom/*-deps.cdx.json` via `pnpm supply-chain:sbom`                         |
| SBOM (images)            | **BLOCKED** until Docker + Trivy rescan                                                        |
| Secret scan              | **PASS** — 0 review/true-positive committed secrets (`pnpm supply-chain:secret-scan`)          |
| Regression suite         | **Partial** — lint/typecheck/security/architecture/public-copy PASS; full test/ops/build below |
| Packaging validate       | **BLOCKED** — requires healthy Docker for `docker.available` + image rebuild                   |
| Phase 9 ACCEPTED         | **No**                                                                                         |

### Phase 9-C verdict

**BLOCKED** (not PASS, not FAIL on product code alone).

App-layer high/critical npm advisories closed; inventory, licenses, dep-tree SBOMs, and secret scan complete. Final runtime image CRITICAL/HIGH clearance and image SBOMs for API/web/migrate **cannot** be completed while Docker Desktop returns engine 500. Per Phase 9-C rules, unavailable scanner path is **BLOCKED**, not PASS.

## 3. Remediation applied in 9-C

| Change         | Detail                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `drizzle-orm`  | Direct deps upgraded `^0.44.2` → `^0.45.2` (API, database, ai-enrichment) — closes GHSA-gpj5-g38j-94v9       |
| `ws`           | Workspace override in `pnpm-workspace.yaml`: `ws@>=8.0.0 <8.21.0` → `8.21.1` — closes high DoS advisory path |
| Docker runtime | `apt-get upgrade` + remove global npm/corepack from API/web/migrate runtime stages                           |
| Scripts        | `scripts/supply-chain/{generate-sbom,scan-images,secret-scan}.mjs` + package scripts                         |
| Docs           | DEPENDENCY_AUDIT, SBOM, THIRD_PARTY_NOTICES, risk R-036/R-037, PHASE_9 plan/report                           |

## 4. Findings summary

### Critical

- **npm advisories:** none open after remediation.
- **Image OS:** residual Debian base CVEs possible; mitigated via `apt-get upgrade` in Dockerfiles; **final counts require Trivy rescan** when Docker is healthy.

### High (remediated at source)

| Finding                                            | Reachability                                    | Status                                                                                |
| -------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| drizzle-orm SQLi identifiers (GHSA-gpj5-g38j-94v9) | Runtime API/migrate if dynamic identifiers used | **Upgraded** to 0.45.2; AgentLint does not call `sql.identifier` with untrusted input |
| ws memory DoS (GHSA-96hv-2xvq-fx4p)                | Web wallet / viem path                          | **Override** to 8.21.1                                                                |
| npm nested tar/glob/sigstore                       | Only under `/usr/local/lib/node_modules/npm`    | **Removed** from runtime images                                                       |

### Moderate residual (accepted temporarily with rationale)

| Package            | Path                         | Decision                                                                                            |
| ------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------- |
| esbuild ≤0.24.2    | dev drizzle-kit              | Accept temporary — **dev-only**, not in runtime images. Owner: eng. Expire: next dep refresh.       |
| postcss &lt;8.5.10 | next → postcss 8.4.31        | Mitigate/configure — blocked on Next pin; monitor Next 16.x. Not unmitigated high.                  |
| uuid &lt;11.1.1    | MetaMask / wallet connectors | Accept temporary — buffer-bounds API surface not invoked by AgentLint. Expire: upstream connectors. |

## 5. SBOM artifacts

| Path                                            | Notes                              |
| ----------------------------------------------- | ---------------------------------- |
| `reports/sbom/api-deps.cdx.json`                | 121 components (prod tree)         |
| `reports/sbom/web-deps.cdx.json`                | 426 components                     |
| `reports/sbom/migrate-deps.cdx.json`            | 15 components                      |
| `reports/sbom/workspace-deps.cdx.json`          | 495 components                     |
| `reports/sbom/index.json`                       | checksum index                     |
| `reports/sbom/licenses-inventory.json`          | license inventory                  |
| Image `reports/sbom/{api,web,migrate}.cdx.json` | **Not finalized** (Docker blocked) |

## 6. Secret scan

- Command: `pnpm supply-chain:secret-scan`
- Result: **total 45 hits classified; review=0; localIgnored=6; fixtures=36**
- Local `.env` gitignored; CI test DB URLs classified fixture; TLS self-signed fixtures classified fixture
- Packaging images: not re-inspected this session (Docker down); prior packaging work excluded secret filenames under `/app`

Values are never printed by the scanner.

## 7. Validation evidence (9-C window)

| Command                          | Result                                                                                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | **PASS**                                                                                                                                                                                             |
| `pnpm audit` (post)              | **0 high / 0 critical / 3 moderate**                                                                                                                                                                 |
| `pnpm lint`                      | **PASS**                                                                                                                                                                                             |
| `pnpm typecheck`                 | **PASS**                                                                                                                                                                                             |
| `pnpm test:security`             | **PASS** (87 tests)                                                                                                                                                                                  |
| `pnpm test:architecture`         | **PASS**                                                                                                                                                                                             |
| `pnpm test:public-copy`          | **PASS**                                                                                                                                                                                             |
| `pnpm supply-chain:secret-scan`  | **PASS** (0 review)                                                                                                                                                                                  |
| `pnpm supply-chain:sbom`         | **PASS** (dep trees)                                                                                                                                                                                 |
| `pnpm test` (full)               | **FAIL (environment)** — `@agentlint/database` integration suite `ECONNREFUSED 127.0.0.1:5432` because local Postgres is down with Docker; unit suites green; not a product regression from 9-C code |
| `pnpm build`                     | **PASS** (including Next.js production build)                                                                                                                                                        |
| `pnpm test:operations`           | **BLOCKED** — requires Docker/Postgres/Redis                                                                                                                                                         |
| `pnpm packaging:validate`        | **BLOCKED** (`docker.available` requires engine)                                                                                                                                                     |
| `pnpm supply-chain:scan-images`  | **BLOCKED** (Docker engine unavailable; later pipe missing after restart)                                                                                                                            |

## 8. Provenance snapshots (pre-commit hashes)

| Artifact                    | SHA256                                                             |
| --------------------------- | ------------------------------------------------------------------ |
| `pnpm-lock.yaml`            | `B78810D4351FE250E8C82428597B3B1C4B58902622552DC4671621B0C817FD44` |
| `docker/Dockerfile.api`     | `C2908E248DC30A21A8A665FECD26CEACD94C1AF429C5176BDDF7AF9519069255` |
| `docker/Dockerfile.web`     | `0A93F594F3E48A41417B797296326D2A3EDF6371C2041A9FA28A0A4282B602E0` |
| `docker/Dockerfile.migrate` | `885F594B544E87CED2E9774EE604397AF6BDF2746B362E509509F27570D5F80F` |

Bit-for-bit image reproducibility is **not claimed**.

## 9. Blockers remaining

| ID       | Issue                                                       | Severity            |
| -------- | ----------------------------------------------------------- | ------------------- |
| B4→9C    | Final Trivy rescan + image SBOM all three packaging images  | **Blocks 9-C PASS** |
| B-Docker | Docker Desktop Linux engine HTTP 500 after restart attempts | Host environment    |
| B5       | Production URLs / TLS                                       | Expected pre-launch |
| B6       | A2MCP paid call in production                               | Expected            |
| R-033    | Staging restart/recovery under load                         | Residual            |
| R-036    | Residual OS CVEs + image rescan incomplete                  | Open partial        |
| R-037    | AGPL/unknown license legal review                           | Open compliance     |
| —        | Phase 9 acceptance / release tag                            | Not started         |

## 10. Explicit non-actions

- No deployment performed
- No git push / remote configured
- No live payment / wallet signature
- No live DeepSeek call
- Phase 9 **not** ACCEPTED
- No release tag

## 11. How to complete 9-C after host recovery

```bash
# Free disk if needed; repair/restart Docker Desktop until `docker info` succeeds
pnpm packaging:build
pnpm supply-chain:scan-images
pnpm packaging:validate
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test
pnpm test:security && pnpm test:architecture && pnpm test:operations
pnpm test:public-copy && pnpm format:check && pnpm build
pnpm audit --prod --audit-level high
```

Update this report with image digests and Trivy CRITICAL/HIGH counts before claiming Phase 9-C PASS.
Update `docs/internal/DEPENDENCY_AUDIT.md` with the same evidence.
Do **not** mark Phase 9 ACCEPTED until the full launch checklist is complete.
