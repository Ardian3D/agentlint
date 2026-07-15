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

Writes CycloneDX 1.5 JSON (package name + version only):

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

| Artifact                                  | Description                         |
| ----------------------------------------- | ----------------------------------- |
| `reports/sbom/{api,web,migrate}.cdx.json` | CycloneDX from final runtime images |
| `reports/image-scans/*-trivy.json`        | CRITICAL/HIGH vulnerability reports |
| `reports/image-scans/summary.json`        | Digests + counts                    |

Images are scanned **locally** via Docker socket. Do not push private images to
external scanning SaaS.

## License inventory

```bash
pnpm licenses list --json > reports/sbom/licenses-inventory.json   # full
pnpm licenses list --prod                                          # prod text
```

See also `docs/internal/DEPENDENCY_AUDIT.md` § License review and
`THIRD_PARTY_NOTICES.md`.

## Retention

Treat `reports/sbom/` and `reports/image-scans/` as **internal release
artifacts**. They may be regenerated; prefer regenerating over hand-editing.
Do not commit Trivy DB caches or huge binary scanner databases.
