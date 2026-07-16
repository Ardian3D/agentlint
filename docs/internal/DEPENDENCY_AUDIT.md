# Phase 9-C Dependency and Supply-Chain Security Audit

| Field                         | Value                                                              |
| ----------------------------- | ------------------------------------------------------------------ |
| **Audit date**                | 2026-07-16                                                         |
| **Phase**                     | 9-C (not full Phase 9 acceptance)                                  |
| **Baseline source (pre 9-C)** | `799b0944ab698392e888c211b024f4bb0596e1af` (Phase 9-B packaging)   |
| **9-C hardening commit**      | `787382b1e9e4229fd3d0b8b536c153bb15b044a3`                         |
| **9-C closure commit**        | See `git log -1 --grep "close phase 9 supply-chain"`               |
| **Source SHA (rebuild)**      | `787382b1e9e4229fd3d0b8b536c153bb15b044a3`                         |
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
| Trivy                                      | `aquasec/trivy:0.72.0` (Docker) | local image CVE scan + image SBOM                                 |
| Docker Scout                               | v1.22.0 present                 | **not used** (requires Docker Hub login; avoided external upload) |
| Grype / Syft                               | not installed                   | optional; documented path via Trivy only                          |
| `scripts/supply-chain/*`                   | repo scripts                    | secret scan, SBOM, image scan orchestration                       |

### Docker preflight (closure run)

| Item             | Result                                                        |
| ---------------- | ------------------------------------------------------------- |
| Client           | Docker 29.6.1 (windows/amd64, context `desktop-linux`)        |
| Server           | Docker Desktop 4.81.0 — Engine 29.6.1 linux/amd64             |
| Compose          | v5.2.0                                                        |
| Linux containers | **Yes** (`OSType=linux`)                                      |
| Free disk (host) | ~10 GB at rebuild start                                       |
| Postgres/Redis   | `agentlint-postgres` / `agentlint-redis` healthy on 127.0.0.1 |
| Trivy image      | `aquasec/trivy:0.72.0` present and runnable                   |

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
| drizzle-orm                        | **^0.45.2** (installed **0.45.2** in image)                     | DB ORM                 |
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

### `@agentlint/database` — production

| Package                 | Spec        | Notes            |
| ----------------------- | ----------- | ---------------- |
| drizzle-orm             | **^0.45.2** | migrate + schema |
| pg, zod, config, shared | prod        | migrate image    |

### Other packages

- **audit-engine / ai-enrichment / payments / config / shared / ui:** primarily workspace + zod (+ drizzle/pg where needed). Dev tooling only outside API/web/migrate images.

### Duplicate majors / deprecations observed

- Multiple `ws` majors historically (7.x WalletConnect + 8.x viem); 8.x pinned ≥8.21.1 via workspace override.
- WalletConnect / MetaMask SDK packages mark **deprecated** reliability notices (not CVEs).
- Multiple `esbuild` majors via drizzle-kit (dev) vs tooling.

## 3. pnpm audit results

### After remediation (lockfile + override) — closure reconfirm

| Severity | Count |
| -------- | ----- |
| critical | 0     |
| high     | **0** |
| moderate | **3** |
| low      | 0     |

### High findings (remediated earlier in 9-C)

#### H1 — `drizzle-orm` SQL identifier injection (GHSA-gpj5-g38j-94v9)

| Field                | Detail                                                     |
| -------------------- | ---------------------------------------------------------- |
| Patched              | ≥0.45.2 (installed 0.45.2; verified in API/migrate images) |
| Runtime reachability | Present in API + migrate images                            |
| AgentLint usage      | No `sql.identifier` / dynamic alias from request input     |
| Status               | **Closed by upgrade**                                      |

#### H2 — `ws` (GHSA-96hv-2xvq-fx4p)

| Field                | Detail                                             |
| -------------------- | -------------------------------------------------- |
| Remediation          | Workspace override `ws@>=8.0.0 <8.21.0` → `8.21.1` |
| Runtime reachability | Web wallet / viem path                             |
| Status               | **Closed by override**                             |

### Moderate residual (reconfirmed 2026-07-16)

| ID                  | Package            | Path                                                  | Reachability                     | Fix available                   | Decision                                                                                                                           |
| ------------------- | ------------------ | ----------------------------------------------------- | -------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| GHSA-67mh-4wv8-2f99 | esbuild ≤0.24.2    | database → drizzle-kit → @esbuild-kit → esbuild       | **Dev-only** (drizzle-kit)       | ≥0.24.3 via drizzle-kit upgrade | **Accept temporarily** — not in runtime images. Owner: eng. **Expire: 2026-10-16** or next dep refresh.                            |
| GHSA-qx2v-qp2m-jg93 | postcss &lt;8.5.10 | web → next → postcss 8.4.31                           | Next CSS stringify path (web)    | ≥8.5.10 — blocked on Next pin   | **Mitigate/configure** — no isolated upgrade without Next release. Monitor Next 16.x. Owner: eng. **Expire: 2026-10-16**.          |
| GHSA-w5hq-g745-h8pq | uuid &lt;11.1.1    | web → rainbowkit → wagmi → MetaMask connectors → uuid | Wallet connector stack (browser) | ≥11.1.1 — blocked on upstream   | **Accept temporarily** — requires caller-provided buffer for v3/v5/v6; AgentLint does not invoke that API. **Expire: 2026-10-16**. |

## 4. Runtime image rebuild and scan (final)

### Images rebuilt from source `787382b1…`

| Image                         | Image ID (local digest equivalent)                                        | Approx size | Runtime user            | Build |
| ----------------------------- | ------------------------------------------------------------------------- | ----------- | ----------------------- | ----- |
| `agentlint-api:packaging`     | `sha256:dd1507f212091942d1b93517cceadafb40ab7e73c6c7da25f08be5bd39219764` | ~110 MB     | `agentlint` (uid 10001) | OK    |
| `agentlint-web:packaging`     | `sha256:d4895e41fa0f2cb3dfc5d2378d6e2c6ee72128c5bad7a93dd3638fd5e1e342ab` | ~109 MB     | `agentlint` (uid 10001) | OK    |
| `agentlint-migrate:packaging` | `sha256:f92e6251f0d93fe733f3755c636bcb947fc1dc31aa442429d5e2dd205072f8eb` | ~96 MB      | `agentlint` (uid 10001) | OK    |

Repo digests after local tag (no registry push): same as image ID (`agentlint-*@sha256:…`).

### Remediation evidence in final layers

| Check                    | API | Web | Migrate |
| ------------------------ | --- | --- | ------- |
| `drizzle-orm` 0.45.2     | Yes | n/a | Yes     |
| npm / corepack removed   | Yes | Yes | Yes     |
| No `/app/.git`           | Yes | Yes | Yes     |
| No `/app/.env`           | Yes | Yes | Yes     |
| No gcc toolchain in PATH | Yes | —   | —       |
| Non-root uid 10001       | Yes | Yes | Yes     |

### Scanner / DB freshness

| Field            | Value                                              |
| ---------------- | -------------------------------------------------- |
| Trivy            | 0.72.0                                             |
| Vulnerability DB | Version 2                                          |
| DB UpdatedAt     | **2026-07-15T19:04:37Z**                           |
| DB DownloadedAt  | **2026-07-16T00:03:26Z** (fresh download for scan) |
| Scan timestamp   | 2026-07-16T00:07–00:10Z                            |
| Stale?           | **No** — updated within last 24h of scan           |

### Final Trivy results (CRITICAL+HIGH; MEDIUM counted)

All three images identical OS surface (`debian 12.15` bookworm-slim lineage after `apt-get upgrade`):

| Image   | Critical | High | Medium | App-layer C/H | OS-layer C/H |
| ------- | -------- | ---- | ------ | ------------- | ------------ |
| api     | 4        | 17   | 57     | **0**         | 21           |
| web     | 4        | 17   | 57     | **0**         | 21           |
| migrate | 4        | 17   | 57     | **0**         | 21           |

**Application/library (node-pkg) critical/high: 0** on all final images.

### OS critical/high packages (all `FixedVersion: null` in Trivy)

| Package family    | Example CVEs                                     | Sev      | Fixed in Debian bookworm? | Reachability assessment                                                                                                                       |
| ----------------- | ------------------------------------------------ | -------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| perl-base         | CVE-2026-13221, CVE-2026-42496, CVE-2026-8376, … | C/H      | **No fix published**      | Base OS package; AgentLint process is Node only. No application invocation of Archive::Tar / regex-compiler attack surface from request path. |
| zlib1g            | CVE-2023-45853 (MiniZip)                         | Critical | **No fix** (MiniZip path) | MiniZip API not used by Node HTTP path; zlib linked by OS libs.                                                                               |
| util-linux family | CVE-2026-53615 (libblkid DOS partitions)         | High     | **No fix**                | Requires local/malicious partition table handling; not exposed by app.                                                                        |
| gzip              | CVE-2026-41992                                   | High     | **No fix**                | LZH decompress path; not app-driven.                                                                                                          |
| libacl1           | CVE-2026-54369                                   | High     | **No fix**                | Local symlink ACL privilege path; container non-root.                                                                                         |
| ncurses           | CVE-2025-69720 (`infocmp`)                       | High     | **No fix**                | CLI tool; not invoked by app entrypoint.                                                                                                      |

**`apt-get update && apt-get -s upgrade` inside runtime image as root: 0 packages upgradable.** Residual OS CVEs are **distro-unfixed**, not unapplied upgrades.

### Temporary acceptance — OS residual (R-036)

| Field                 | Detail                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision              | **Accept temporarily with documented rationale** (cannot upgrade/remove without distro fix or base-image major change)                        |
| Runtime reachability  | Investigated — all findings are OS packages; **zero app-layer C/H**; process entry is `node` as non-root                                      |
| Exploit preconditions | Local privilege / malicious archive / specialized CLI tools / MiniZip — not AgentLint HTTP/request surface                                    |
| Compensating controls | Non-root runtime; no shell entrypoint; npm/toolchains stripped; private PG/Redis; fail-closed secrets; network isolation in packaging compose |
| Risk owner            | monorepo maintainers + Phase 9 ops                                                                                                            |
| Expiration            | **2026-10-16** or when Debian bookworm / `node:22-bookworm-slim` publishes fixed packages (whichever first)                                   |
| Rebuild trigger       | New base image tag or security DSA for zlib/perl/util-linux                                                                                   |

This acceptance applies only to **distro-unfixed OS packages**. Any future **app-layer** critical/high must be upgraded/removed before Phase 9 acceptance.

## 5. Lockfile and install integrity

| Check                            | Result                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | **PASS**                                                                                             |
| Lockfile committed               | Yes                                                                                                  |
| Integrity hashes                 | Present                                                                                              |
| Unexpected git/file/tarball deps | **None** (workspace `link:` only)                                                                    |
| Custom registry                  | None (default npm)                                                                                   |
| Lifecycle scripts                | `onlyBuiltDependencies` allowlist: esbuild, sharp, bufferutil, keccak, utf-8-validate, unrs-resolver |

## 6. License review (R-037) — reconfirmed

| Package / family               | License reported             | Path                                               | Direct/transitive | Runtime image?                                                    | Notes for PO/legal                                                                                                                                                                    |
| ------------------------------ | ---------------------------- | -------------------------------------------------- | ----------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ua-parser-js@2.0.10`          | **AGPL-3.0-or-later**        | web → `@rainbow-me/rainbowkit` → ua-parser-js      | Transitive        | **Web** (browser)                                                 | Strong copyleft; bundled client code may trigger source obligations if distributed — **PO/legal review required**. No drop-in non-AGPL replacement without replacing RainbowKit path. |
| `@metamask/*` SDK packages     | **Unknown** (pnpm metadata)  | web → rainbowkit → wagmi connectors → MetaMask SDK | Transitive        | **Web** (browser)                                                 | Upstream LICENSE files exist on GitHub; inventory metadata incomplete. Verify before external binary distribution.                                                                    |
| `sharp` / `@img/sharp-win32-*` | Apache-2.0 (+ LGPL on win32) | web → next → sharp                                 | Transitive        | Linux images use linux sharp optional; **win32 dual is host/dev** | Host optional native; Linux runtime uses Apache-licensed platform packages primarily.                                                                                                 |

**Status:** R-037 remains **OPEN for product-owner/legal review**.  
**Does R-037 block Phase 9-C?** **No** — compliance review, not an unmitigated CVE.  
**Does R-037 block final production launch / external binary redistribution?** **Yes, until PO/legal signs off** (per project policy).

Notices file: `THIRD_PARTY_NOTICES.md`.

## 7. SBOM

### Dependency-tree SBOMs

| Artifact                               | Components |
| -------------------------------------- | ---------- |
| `reports/sbom/api-deps.cdx.json`       | 121        |
| `reports/sbom/web-deps.cdx.json`       | 426        |
| `reports/sbom/migrate-deps.cdx.json`   | 15         |
| `reports/sbom/workspace-deps.cdx.json` | 495        |

### Final image SBOMs (CycloneDX 1.7 via Trivy)

| Artifact                                                   | Components     | Image ID           |
| ---------------------------------------------------------- | -------------- | ------------------ |
| `reports/sbom/api.cdx.json` / `api-image.cdx.json`         | 227            | `sha256:dd1507f2…` |
| `reports/sbom/web.cdx.json` / `web-image.cdx.json`         | 110            | `sha256:d4895e41…` |
| `reports/sbom/migrate.cdx.json` / `migrate-image.cdx.json` | 112            | `sha256:f92e6251…` |
| `reports/sbom/index.json`                                  | checksum index | —                  |

Secret-like content scan of SBOM JSON: **clean**.

Commands:

```bash
pnpm supply-chain:sbom          # dep trees
pnpm supply-chain:scan-images   # image CVE + SBOM (requires Docker + Trivy)
```

## 8. Secret / artifact scan

| Result                                             | Detail                                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| Repo secret scan (`pnpm supply-chain:secret-scan`) | total 45; **review=0**; localIgnored=6; fixtures=36; **cleanImages=3**            |
| Packaging images                                   | No `.env`, no `.git`, no npm tree; non-root                                       |
| Web source maps                                    | Present under Next standalone server output (build artifact; no secrets observed) |

Values never printed by the scanner.

## 9. Provenance (build reproducibility)

| Artifact                 | Value / policy                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------- |
| Source commit            | `787382b1e9e4229fd3d0b8b536c153bb15b044a3`                                         |
| Node / pnpm              | 22.17.1 / 11.11.0                                                                  |
| Build command            | `pnpm packaging:build`                                                             |
| Build args (web)         | `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000`, `NEXT_PUBLIC_APP_NAME=AgentLint` |
| Timestamp policy         | BuildKit timestamps not forced reproducible                                        |
| Bit-for-bit reproducible | **Not claimed**                                                                    |

## 10. Regression evidence (closure)

| Command                          | Result                                                         |
| -------------------------------- | -------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | **PASS**                                                       |
| `pnpm lint`                      | **PASS**                                                       |
| `pnpm typecheck`                 | **PASS**                                                       |
| `pnpm test`                      | **PASS**                                                       |
| `pnpm test:security`             | **PASS** (87)                                                  |
| `pnpm test:architecture`         | **PASS**                                                       |
| `pnpm test:operations`           | **PASS** (47)                                                  |
| `pnpm test:public-copy`          | **PASS**                                                       |
| `pnpm format:check`              | **PASS** after `.prettierignore` for lockfile + generated SBOM |
| `pnpm build`                     | **PASS**                                                       |
| `pnpm packaging:validate`        | **PASS** 24/24                                                 |
| `pnpm audit`                     | 0 high/critical; 3 moderate                                    |

Packaging validate covers: non-root images, no secret filenames, private PG/Redis, one-shot migrate, API no auto-migrate, fail-closed production secrets tests, no live provider embeds. Optional compose smoke (`PACKAGING_SMOKE=1`) not required for default validate.

## 11. Phase 9-C acceptance checklist

| Criterion                            | Status                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Dependency inventory complete        | **PASS**                                                                                                    |
| Package audit complete               | **PASS** (0 high/critical open in npm)                                                                      |
| Final runtime images scanned         | **PASS** (fresh Trivy DB; results recorded)                                                                 |
| SBOMs generated                      | **PASS** (dep trees + image CycloneDX)                                                                      |
| Secret scan clean / resolved         | **PASS**                                                                                                    |
| License review documented            | **PASS** (R-037 open for PO/legal, not 9-C blocker)                                                         |
| No unmitigated critical/high         | **PASS** — app-layer 0; OS residual **temporarily accepted** with reachability, controls, owner, expiration |
| Full regression + packaging validate | **PASS**                                                                                                    |

## 12. Phase 9-C verdict

**PASS** (Phase 9 overall remains **not ACCEPTED**).

## 13. Explicit non-actions

- No production deployment
- No git push / remote configuration
- No payment, wallet signature, or live DeepSeek call
- No release tag
- Phase 9 **not ACCEPTED**
