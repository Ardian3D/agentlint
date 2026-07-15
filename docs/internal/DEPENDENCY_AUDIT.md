# Phase 9-C Dependency and Supply-Chain Security Audit

| Field                         | Value                                                              |
| ----------------------------- | ------------------------------------------------------------------ |
| **Audit date**                | 2026-07-16                                                         |
| **Phase**                     | 9-C (not full Phase 9 acceptance)                                  |
| **Baseline source (pre 9-C)** | `799b0944ab698392e888c211b024f4bb0596e1af` (Phase 9-B packaging)   |
| **9-C hardening commit**      | See `git log -1 --grep "harden production dependencies"`           |
| **Node**                      | v22.17.1 (engines `>=20.9 <23`)                                    |
| **pnpm**                      | 11.11.0 (`packageManager` field)                                   |
| **Registry**                  | default npm registry (no custom `.npmrc`)                          |
| **Lockfile**                  | `pnpm-lock.yaml` v9.0, committed, integrity hashes present         |
| **Lockfile SHA256**           | `B78810D4351FE250E8C82428597B3B1C4B58902622552DC4671621B0C817FD44` |
| **Dockerfile.api SHA256**     | `C2908E248DC30A21A8A665FECD26CEACD94C1AF429C5176BDDF7AF9519069255` |
| **Dockerfile.web SHA256**     | `0A93F594F3E48A41417B797296326D2A3EDF6371C2041A9FA28A0A4282B602E0` |
| **Dockerfile.migrate SHA256** | `885F594B544E87CED2E9774EE604397AF6BDF2746B362E509509F27570D5F80F` |
| **Deployment / push**         | **None**                                                           |

## 1. Tools used

| Tool                                       | Version / form                  | Purpose                                                           |
| ------------------------------------------ | ------------------------------- | ----------------------------------------------------------------- |
| `pnpm audit`                               | pnpm 11.11.0                    | npm advisory DB against lockfile                                  |
| `pnpm list` / `pnpm why` / `pnpm licenses` | pnpm 11.11.0                    | inventory, reachability, licenses                                 |
| Trivy                                      | `aquasec/trivy:0.72.0` (Docker) | local image CVE scan + optional image SBOM                        |
| Docker Scout                               | v1.22.0 present                 | **not used** (requires Docker Hub login; avoided external upload) |
| Grype / Syft                               | not installed                   | optional; documented path via Trivy only                          |
| `scripts/supply-chain/*`                   | repo scripts                    | secret scan, SBOM, image scan orchestration                       |

## 2. Dependency inventory (direct)

### Root (`agentlint`) — development only

| Package    | Spec   | Use | Runtime image? |
| ---------- | ------ | --- | -------------- |
| prettier   | ^3.6.2 | dev | No             |
| turbo      | ^2.5.4 | dev | No             |
| typescript | ^5.8.3 | dev | No             |

### `@agentlint/api` — production

| Package                            | Spec (post 9-C)                                                 | Notes                  |
| ---------------------------------- | --------------------------------------------------------------- | ---------------------- |
| workspace packages                 | ai-enrichment, audit-engine, config, database, payments, shared | compiled dist in image |
| `@okxweb3/x402-{core,evm,express}` | pinned 0.1.x / 0.2.x                                            | payments               |
| cors, express, helmet              | ^2 / ^5 / ^8                                                    | HTTP                   |
| drizzle-orm                        | **^0.45.2**                                                     | DB ORM (upgraded 9-C)  |
| ioredis, pg                        | ^5 / ^8                                                         | Redis / Postgres       |
| pino, pino-http                    | ^9 / ^10                                                        | logging                |
| zod                                | ^3                                                              | validation             |

Dev: eslint, vitest, tsx, types, supertest — **not** in prod image.

### `@agentlint/web` — production

| Package                             | Spec    | Notes                |
| ----------------------------------- | ------- | -------------------- |
| next                                | ^16.0.0 | standalone runtime   |
| react / react-dom                   | ^19.1.0 | UI                   |
| @rainbow-me/rainbowkit, wagmi, viem | pinned  | wallet UI (browser)  |
| @tanstack/react-query, motion       | prod    | client               |
| workspace: payments, shared, ui     | —       | browser-safe exports |

Dev: playwright, tailwind, eslint, vitest — not in standalone image.

### `@agentlint/database` — production

| Package                 | Spec        | Notes            |
| ----------------------- | ----------- | ---------------- |
| drizzle-orm             | **^0.45.2** | migrate + schema |
| pg, zod, config, shared | prod        | migrate image    |

Dev: drizzle-kit, tsx, vitest — not in migrate runtime.

### Other packages

- **audit-engine / ai-enrichment / payments / config / shared / ui:** primarily workspace + zod (+ drizzle/pg where needed). Dev tooling only outside API/web/migrate images.

### Duplicate majors / deprecations observed

- Multiple `ws` majors historically (7.x WalletConnect + 8.x viem); 8.x pinned ≥8.21.1 via workspace override for vulnerable range.
- WalletConnect / MetaMask SDK packages mark **deprecated** reliability notices (not CVEs).
- Multiple `esbuild` majors via drizzle-kit (dev) vs tooling.

## 3. pnpm audit results

### Before remediation

| Severity | Count |
| -------- | ----- |
| critical | 0     |
| high     | **2** |
| moderate | 4     |
| low      | 0     |

### After remediation (lockfile + override)

| Severity | Count |
| -------- | ----- |
| critical | 0     |
| high     | **0** |
| moderate | **3** |
| low      | 0     |

### High findings (remediated)

#### H1 — `drizzle-orm` SQL identifier injection (GHSA-gpj5-g38j-94v9 / CVE-2026-39356)

| Field                 | Detail                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Installed (before)    | 0.44.7                                                                                                                        |
| Vulnerable            | &lt;0.45.2                                                                                                                    |
| Patched               | ≥0.45.2                                                                                                                       |
| Paths                 | api, database, ai-enrichment (direct)                                                                                         |
| Runtime reachability  | **Present in API + migrate images**                                                                                           |
| Exploit preconditions | Untrusted input passed to `sql.identifier()` / dynamic `.as()` aliases                                                        |
| AgentLint usage       | **No `sql.identifier` / dynamic alias from request input** (repo search empty); static schema + parameterized `sql` fragments |
| Remediation           | **Upgrade** direct deps to `^0.45.2` (installed 0.45.2)                                                                       |
| Status                | **Closed by upgrade**                                                                                                         |

#### H2 — `ws` memory exhaustion / related (GHSA-96hv-2xvq-fx4p high; GHSA-58qx-3vcg-4xpx moderate)

| Field                | Detail                                                                               |
| -------------------- | ------------------------------------------------------------------------------------ |
| Installed (before)   | 8.18.0 on some viem/isows paths                                                      |
| Vulnerable           | ≥8.0.0 &lt;8.21.0 (high); &lt;8.20.1 (moderate)                                      |
| Patched              | ≥8.21.0 / ≥8.20.1                                                                    |
| Paths                | web → rainbowkit/wagmi → WalletConnect → viem → isows → ws                           |
| Runtime reachability | **Browser/web wallet stack** (web image / client); not API server listen path        |
| Remediation          | **pnpm workspace override** `ws@>=8.0.0 <8.21.0` → `8.21.1` in `pnpm-workspace.yaml` |
| Status               | **Closed by override** (8.21.1 / 8.21.0 remain in tree; no vulnerable 8.18.x)        |

### Moderate residual (documented, not Phase 9 acceptance blockers alone)

| ID                  | Package            | Path                         | Decision                                                                                                                                                                                                    |
| ------------------- | ------------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GHSA-67mh-4wv8-2f99 | esbuild ≤0.24.2    | **dev** drizzle-kit chain    | **Accept temporarily** — dev-only; not in runtime images. Revisit when upgrading drizzle-kit. Owner: eng. Expire: next dependency refresh / Phase 9 post-launch.                                            |
| GHSA-qx2v-qp2m-jg93 | postcss &lt;8.5.10 | next → postcss 8.4.31        | **Mitigate/configure** — XSS in CSS stringify; Next pins postcss. No safe isolated upgrade without Next release. Monitor Next 16.x patch train. Not treated as unmitigated _high_.                          |
| GHSA-w5hq-g745-h8pq | uuid &lt;11.1.1    | MetaMask / wallet connectors | **Accept temporarily** — requires caller-provided buffer for v3/v5/v6; AgentLint does not invoke that API surface. Upgrade blocked on upstream connectors. Expire: when wagmi/rainbowkit pull patched uuid. |

## 4. Runtime image scan (Trivy)

### Scanner

- Image: `aquasec/trivy:0.72.0`
- Local only (Docker socket); no private image push to SaaS.
- Docker Scout available but **login-gated** — not used.

### API image (pre-final rebuild scan evidence)

Tag: `agentlint-api:packaging`  
OS: Debian 12.11 (bookworm-slim base `node:22.17.1-bookworm-slim`)

**App-layer HIGH (historical scan of older image layers):**

| Package                           | Location                             | Disposition                                                                       |
| --------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------- |
| drizzle-orm 0.44.7                | `/app/node_modules`                  | Fixed to **0.45.2** in rebuilt image (verified `require(...).version` → `0.45.2`) |
| glob / minimatch / tar / sigstore | `/usr/local/lib/node_modules/npm/**` | **Removed** — npm/corepack stripped from runtime stage; process runs `node` only  |

**OS-layer CRITICAL/HIGH:** Debian base packages (gnutls, zlib, perl-base, util-linux family, pam, etc.). Runtime Dockerfiles now run `apt-get upgrade` before dropping lists. Residual OS CVEs may remain until Debian publishes fixes for the slim image snapshot.

**Post-hardening rescan status (2026-07-16, rechecked after Docker Desktop restart):** Docker Desktop Linux engine still returns **HTTP 500** on `docker version` / `docker info` / `docker images` (`dockerDesktopLinuxEngine` pipe). Client 29.6.1 is present; server is not healthy. Treat **full three-image CRITICAL/HIGH clearance** and **image SBOM digests** as **BLOCKED** until the engine recovers and operators run:

```bash
pnpm packaging:build
pnpm supply-chain:scan-images
pnpm packaging:validate
```

Do not claim PASS for image CVE clearance without that evidence. Scanner database freshness cannot be verified while Docker is down — mark image-scan checks **BLOCKED**, not PASS.

### Base image policy

| Item                     | Policy                                                                           |
| ------------------------ | -------------------------------------------------------------------------------- |
| Node major               | **22** LTS within engines                                                        |
| Tag                      | `node:22.17.1-bookworm-slim` ARG (controlled pin; digest pin optional follow-up) |
| Variant                  | slim — no full build toolchain in runtime                                        |
| Runtime package managers | npm/corepack **removed**                                                         |
| Compilers                | not installed in runtime                                                         |
| Tag updates              | rebuild + `packaging:validate` + Trivy rescan required                           |

## 5. Lockfile and install integrity

| Check                            | Result                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | PASS (after 9-C lockfile update)                                                                     |
| Lockfile committed               | Yes                                                                                                  |
| Integrity hashes                 | Present (≈1099 integrity entries)                                                                    |
| Unexpected git/file/tarball deps | **None** (workspace `link:` only)                                                                    |
| Custom registry                  | None (default npm)                                                                                   |
| Lifecycle scripts                | `onlyBuiltDependencies` allowlist: esbuild, sharp, bufferutil, keccak, utf-8-validate, unrs-resolver |

## 6. License review

- Inventory: `pnpm licenses list` → `reports/sbom/licenses-inventory.json` (when generated).
- Notices: `THIRD_PARTY_NOTICES.md`.
- **Flagged for legal/PO review:** `ua-parser-js` (AGPL-3.0-or-later), MetaMask SDK **Unknown** license metadata, sharp win32 LGPL dual (host optional).
- No legal conclusion beyond evidence.

## 7. SBOM

Commands: `pnpm supply-chain:sbom` (deps) and `pnpm supply-chain:scan-images` (images + Trivy).  
Paths documented in `docs/internal/SBOM.md`.

## 8. Secret / artifact scan

Command: `pnpm supply-chain:secret-scan`

| Result                                      | Detail                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| Review / true positives (committed secrets) | **0**                                                                  |
| Local ignored `.env`                        | Present on developer machine only; gitignored; not in images           |
| CI DB URLs                                  | Local compose-style test credentials in workflows (classified fixture) |
| TLS test fixtures                           | Self-signed PEM under audit-engine fixtures (classified fixture)       |
| Packaging images                            | No known secret filenames under `/app`                                 |

Values never printed by the scanner.

## 9. Provenance (build reproducibility)

| Artifact                     | Value / policy                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| Source commit (9-B baseline) | `799b0944ab698392e888c211b024f4bb0596e1af`                                          |
| Node / pnpm                  | 22.17.1 / 11.11.0                                                                   |
| Lockfile SHA256              | recompute with `Get-FileHash pnpm-lock.yaml` after each change                      |
| Dockerfile SHA256            | recompute after edits                                                               |
| Build commands               | `pnpm packaging:build` / individual `docker build -f docker/Dockerfile.*`           |
| Build args (web)             | `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_APP_NAME` (**build-time only**)            |
| Timestamp policy             | BuildKit timestamps not forced reproducible                                         |
| Bit-for-bit reproducible     | **Not claimed** — only reasonably repeatable from same commit + lockfile + base tag |

## 10. Remediation summary

| Finding                       | Action                                                                     |
| ----------------------------- | -------------------------------------------------------------------------- |
| drizzle-orm high              | **upgrade** to 0.45.2                                                      |
| ws high/moderate              | **override** to 8.21.1                                                     |
| npm nested tar/glob highs     | **remove** npm from runtime images                                         |
| OS CVEs                       | **mitigate** via `apt-get upgrade` in runtime; residual until distro fixes |
| moderate postcss/uuid/esbuild | **document** residual (dev or blocked on upstream)                         |

## 11. Phase 9-C acceptance checklist

| Criterion                               | Status                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Dependency inventory complete           | **PASS**                                                                                                                                 |
| Package audit complete                  | **PASS** (0 high/critical open in pnpm audit)                                                                                            |
| Final runtime images scanned            | **BLOCKED** (Docker engine failure mid re-scan; API partial evidence only)                                                               |
| SBOMs generated                         | **PASS** for dep-tree; image SBOM **BLOCKED** until Docker recovers                                                                      |
| Secret scan clean / resolved            | **PASS**                                                                                                                                 |
| License review documented               | **PASS**                                                                                                                                 |
| No unmitigated critical/high (app deps) | **PASS** for npm advisories; OS residual documented                                                                                      |
| Full regression + packaging validate    | **Partial** — lint/typecheck/security/architecture/public-copy PASS; packaging validate + image rebuild **BLOCKED** on Docker engine 500 |

## 12. Explicit non-actions

- No production deployment
- No git push / remote configuration
- No payment, wallet signature, or live DeepSeek call
- Phase 9 **not ACCEPTED**
