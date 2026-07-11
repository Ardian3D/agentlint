# Public documentation

This folder holds documentation intended for public product surfaces and deployment with the website or public README.

Planned contents (later phases):

| Document          | Purpose                                              |
| ----------------- | ---------------------------------------------------- |
| `API.md`          | A2MCP and public API contracts                       |
| `SECURITY.md`     | What AgentLint checks, what it does not, SSRF stance |
| `PRIVACY.md`      | Data retention and redaction                         |
| `TERMS.md`        | Terms of use                                         |
| `INTEGRATIONS.md` | OKX.AI, x402, X Layer integration guides             |

## Rules

- Describe AgentLint as a permanent production platform for AI agent, MCP, API, and ASP readiness audits.
- Use long-term product language only; do not frame the product as temporary or event-specific.
- Do **not** link to `docs/internal/`, `reports/`, `submission-checklist/`, or `launch-notes/internal/`.
- Public copy must pass `pnpm test:public-copy` once the monorepo is available.
