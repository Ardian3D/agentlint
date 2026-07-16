# Software Bill of Materials (SBOM)

**Status:** Phase 9-C internal artifact  
**Not a public product page** — do not link from the marketing site.

## Purpose

Track production dependency composition for AgentLint packaging images and
workspace production trees. Used for supply-chain review, incident response,
and Phase 9 acceptance evidence.

## Generation commands

### Dependency-tree SBOMs (always available)

```bash
pnpm supply-chain:sbom
# or: node scripts/supply-chain/generate-sbom.mjs
```

Writes CycloneDX JSON (package name + version):

| Artifact                               | Scope                      |
| -------------------------------------- | -------------------------- |
| `reports/sbom/api-deps.cdx.json`       | `@agentlint/api` prod tree |
| `reports/sbom/web-deps.cdx.json`       | `@agentlint/web` prod tree |
| `reports/sbom/migrate-deps.cdx.json`   | `@agentlint/database` prod |
| `reports/sbom/workspace-deps.cdx.json` | all workspaces prod        |
| `reports/sbom/index.json`              | checksum index             |

No secrets, env values, or absolute host paths are embedded intentionally.

### Image SBOMs (requires Docker + Trivy)

```bash
# Optional local scanner image (not an app runtime dependency)
docker pull aquasec/trivy:0.72.0

pnpm packaging:build
pnpm supply-chain:scan-images
```

Writes:

| Artifact                                           | Description                                |
| -------------------------------------------------- | ------------------------------------------ |
| `reports/sbom/api.cdx.json`                        | CycloneDX from API runtime image           |
| `reports/sbom/web.cdx.json`                        | CycloneDX from web runtime image           |
| `reports/sbom/migrate.cdx.json`                    | CycloneDX from migrate runtime image       |
| `reports/sbom/api-image.cdx.json` (alias copy)     | Same as `api.cdx.json`                     |
| `reports/sbom/web-image.cdx.json` (alias copy)     | Same as `web.cdx.json`                     |
| `reports/sbom/migrate-image.cdx.json` (alias copy) | Same as `migrate.cdx.json`                 |
| `reports/image-scans/*-trivy.json`                 | CRITICAL/HIGH/MEDIUM vulnerability reports |
| `reports/image-scans/summary.json`                 | Digests + counts + Trivy DB timestamps     |

Images are scanned **locally** via Docker socket. Do not push private images to
external scanning SaaS.

### Final image digests (2026-07-16 closure)

| Image                         | Image ID                                                                  |
| ----------------------------- | ------------------------------------------------------------------------- |
| `agentlint-api:packaging`     | `sha256:dd1507f212091942d1b93517cceadafb40ab7e73c6c7da25f08be5bd39219764` |
| `agentlint-web:packaging`     | `sha256:d4895e41fa0f2cb3dfc5d2378d6e2c6ee72128c5bad7a93dd3638fd5e1e342ab` |
| `agentlint-migrate:packaging` | `sha256:f92e6251f0d93fe733f3755c636bcb947fc1dc31aa442429d5e2dd205072f8eb` |

Source commit for rebuild: `787382b1e9e4229fd3d0b8b536c153bb15b044a3`.

## License inventory

```bash
pnpm licenses list --json > reports/sbom/licenses-inventory.json   # full
pnpm licenses list --prod                                          # prod text
```

See also `docs/internal/DEPENDENCY_AUDIT.md` § License review and
`THIRD_PARTY_NOTICES.md`.

## Retention

Treat `reports/sbom/` and `reports/image-scans/` as **internal release
artifacts**. Prefer regenerating over hand-editing.
Do not commit Trivy DB caches or huge binary scanner databases.
`reports/image-scans/` is gitignored; regenerate with `pnpm supply-chain:scan-images`.
