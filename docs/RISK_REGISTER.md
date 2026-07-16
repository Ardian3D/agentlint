# AgentLint Risk Register

- **Version:** 1.14 (Phase 9 production launch planning)
- **Date:** 2026-07-16
- **Source:** PRD v1.1 §39 expanded for Phase 0 operations
- **Owner model:** Component-level until a named operator is assigned

Probability and impact use: **Low | Medium | High | Critical**.

---

## R-001 SSRF via target URL

| Field              | Detail                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | Attackers submit URLs that resolve to internal networks, cloud metadata, or loopback, using AgentLint as a proxy.                                                                                                                                                                                                                                              |
| **Probability**    | Medium                                                                                                                                                                                                                                                                                                                                                         |
| **Impact**         | Critical                                                                                                                                                                                                                                                                                                                                                       |
| **Mitigation**     | **Phase 3 + hardening:** `TargetSafetyGuard` + `SafeHttpClient` — scheme/credential/port policy, IP classification, all-DNS validation, pin-to-public-IP connect, peer address check, manual redirects, request-header allowlist, POST redirect deny, identity-only compression, public API without transport injection. Public audit route still not exposed. |
| **Detection**      | `pnpm test:security`; guard error codes; future ops metrics on block rates.                                                                                                                                                                                                                                                                                    |
| **Owner**          | `packages/audit-engine` target-guard                                                                                                                                                                                                                                                                                                                           |
| **Phase 3 status** | Mitigated for library path (hardening patch applied); residual risk until Phase 4+ only uses this client for all outbound fetches.                                                                                                                                                                                                                             |
| **Phase 4 status** | Deterministic orchestrator samples only via `createSafeHttpClient()`; architecture tests forbid direct network APIs in engine modules. Public audit route still absent.                                                                                                                                                                                        |

## R-002 DNS rebinding

| Field              | Detail                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | Hostname first resolves to a public IP, then rebinds to a private IP on subsequent lookup or redirect.                                                                    |
| **Probability**    | Medium                                                                                                                                                                    |
| **Impact**         | Critical                                                                                                                                                                  |
| **Mitigation**     | **Phase 3 implemented:** re-resolve every hop; connect only to validated public IP with TLS SNI hostname; `remoteAddress` must match allowed set; mismatch → fail closed. |
| **Detection**      | Unit tests for rebind + peer mismatch; `TARGET_DNS_REBINDING_DETECTED` / `TARGET_CONNECTION_ADDRESS_MISMATCH`.                                                            |
| **Owner**          | target-guard / safe HTTP client                                                                                                                                           |
| **Phase 3 status** | Mitigated with peer verification tests; no production private bypass flag.                                                                                                |

## R-003 Endpoint abuse / unauthorized scanning

| Field              | Detail                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | Attackers use AgentLint to probe third-party endpoints without consent at high volume.                                                                                                                                                                                                                                                                                                                                     |
| **Probability**    | Medium                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Impact**         | High                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Mitigation**     | Guard enforces AgentLint User-Agent on safe client; passive public mode only. **Phase 6:** Redis rate limits on audit create (per hashed IP + target host), status poll, and report read; **create fails closed** if Redis limiter unavailable (503); reads may fail-open; public URL query/fragment rejection; opaque unlisted handles; no fixture/private bypass on public API. Ownership-verified active mode deferred. |
| **Detection**      | Operator metrics (queue depths, denylist/SSRF block codes, rate-limit hits); alert evaluator `SSRF_BLOCK_SURGE` / queue depth; abuse reports.                                                                                                                                                                                                                                                                              |
| **Owner**          | API rate-limit middleware + protected internal operations API/CLI (`/internal/v1/operations/*`)                                                                                                                                                                                                                                                                                                                            |
| **Phase 3 status** | Partial — network destination controls landed; volume abuse controls not yet.                                                                                                                                                                                                                                                                                                                                              |
| **Phase 6 status** | **Accepted / closed for Phase 6 product review** — mitigated for MVP create path (fail-closed limiter + query rejection + durable queue). Residual operational abuse risk if attackers rotate IPs under limit remains an ops concern, not an open Phase 6 gate.                                                                                                                                                            |

## R-004 DDoS amplification

| Field              | Detail                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | Many concurrent audit requests cause AgentLint to open many outbound connections, amplifying load against targets or exhausting our capacity.                                                                                                                                                                                                       |
| **Probability**    | Medium                                                                                                                                                                                                                                                                                                                                              |
| **Impact**         | High                                                                                                                                                                                                                                                                                                                                                |
| **Mitigation**     | **Phase 3 + hardening:** hard wall-clock `TARGET_TOTAL_TIMEOUT_MS` via `RequestDeadline` + AbortController; phase timeouts capped by remaining; response size limits; redirect bodies destroyed immediately (no hang). **Phase 8:** Redis ZSET distributed concurrency leases (global + per-host), fail-closed create rate limits, execution pause. |
| **Detection**      | Outbound concurrency lease holders; queue depth metrics; latency SLOs; alert evaluator queue depth.                                                                                                                                                                                                                                                 |
| **Owner**          | audit orchestrator + Redis rate limits + `ConcurrencyLeaseManager`                                                                                                                                                                                                                                                                                  |
| **Phase 3 status** | Partial — hard total deadline + size limits; concurrency not yet.                                                                                                                                                                                                                                                                                   |
| **Phase 8 status** | **Implemented (automated)** — distributed global/per-host leases + multi-worker tests; residual capacity tuning is ops.                                                                                                                                                                                                                             |

## R-005 Oversized response

| Field              | Detail                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Description**    | Target returns multi-GB or infinite stream responses, exhausting memory/disk.                                                                                                                                                                    |
| **Probability**    | Medium                                                                                                                                                                                                                                           |
| **Impact**         | High                                                                                                                                                                                                                                             |
| **Mitigation**     | **Phase 3 + hardening:** `readBoundedBody` enforces `TARGET_MAX_RESPONSE_BYTES` (default 1 MiB); body + total deadline abort; `Accept-Encoding: identity` only (no decompression claim); redirect bodies destroyed immediately and never stored. |
| **Detection**      | `TARGET_RESPONSE_TOO_LARGE` / timeout unit tests; future metrics.                                                                                                                                                                                |
| **Owner**          | safe HTTP client                                                                                                                                                                                                                                 |
| **Phase 3 status** | Mitigated for safe-client path (identity encoding only).                                                                                                                                                                                         |

## R-006 DeepSeek downtime

| Field              | Detail                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Description**    | DeepSeek API unavailable or slow; enrichment fails.                                                                                                                                        |
| **Probability**    | Medium                                                                                                                                                                                     |
| **Impact**         | Medium                                                                                                                                                                                     |
| **Mitigation**     | **Phase 5:** deterministic audit always completes; enrichment `failed`/`skipped` with safe error code; mock fallback offline; AI disabled by default; no score/report mutation on failure. |
| **Detection**      | AI failure rate; timeout metrics; fixture suite for timeout/429.                                                                                                                           |
| **Owner**          | `@agentlint/ai-enrichment`                                                                                                                                                                 |
| **Phase 5 status** | Mitigated for library path; public orchestration still later.                                                                                                                              |
| **Phase 6 status** | **Accepted / closed for Phase 6 product review** — mitigated for public path (optional post-complete enrichment; AI failure does not change audit/report status or score).                 |

## R-007 DeepSeek prompt injection

| Field              | Detail                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | Target-derived text contains instructions that try to alter model behavior, leak prompts, invent findings, or change scores.                                           |
| **Probability**    | Medium                                                                                                                                                                 |
| **Impact**         | High                                                                                                                                                                   |
| **Mitigation**     | **Phase 5:** untrusted delimiters; system hard rules; strict Zod output; reject score/grade fields; known-findingKey set only; injection fixture in `pnpm ai:fixture`. |
| **Detection**      | Schema validation failures; `AI_FORBIDDEN_FIELD` / `AI_UNKNOWN_FINDING_KEY`; injection fixture.                                                                        |
| **Owner**          | `@agentlint/ai-enrichment` prompts + schemas                                                                                                                           |
| **Phase 5 status** | Mitigated for enrichment package; remains residual for any future listing-copy AI paths.                                                                               |

## R-008 DeepSeek cost overrun

| Field              | Detail                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Description**    | Token usage makes AI cost exceed margin on low-price audits.                                                                                                       |
| **Probability**    | Low–Medium                                                                                                                                                         |
| **Impact**         | Medium                                                                                                                                                             |
| **Mitigation**     | **Phase 5:** default flash model; max input bytes; max output tokens; max 1 retry; AI off by default; `estimated_cost_usd` null unless pricing config is reliable. |
| **Detection**      | Token sums + estimated cost total/per-completed-audit on protected `/economics` and `/audit-costs` when cost is stored; null when unknown.                         |
| **Owner**          | AI client + protected operator economics API/CLI                                                                                                                   |
| **Phase 5 status** | Bounded; live cost ceiling enforcement optional until pricing config is wired.                                                                                     |

## R-009 Duplicate paid execution

| Field           | Detail                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Client retries after payment cause multiple outbound scans, duplicate audits, or inconsistent charges perception.                                                                                                                                                                                                                                                                                         |
| **Probability** | Medium                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Impact**      | High                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Mitigation**  | **Phase 7 security closure:** required `Idempotency-Key`; unique `idempotency_key_hash` (paid-operation binding); always-on request fingerprint; unique authorization fingerprint + settlement tx hash; verify/settle ownership fencing (claim token / CAS); settled-only unlock; settled-without-audit recovery (single audit attach); reconciliation without re-settle; no public markPaid/forceSettle. |
| **Detection**   | Dual-service shared-DB race test; dual verify/settle fixtures; recovery dual-worker fixtures; payment vs audit cardinality checks.                                                                                                                                                                                                                                                                        |
| **Owner**       | `@agentlint/payments` + `payment_intents` + API ASP route                                                                                                                                                                                                                                                                                                                                                 |
| **Phase 7**     | Automated mitigations **implemented**. Product-owner live testnet E2E **Accepted** (2026-07-15): one settled payment → one completed audit; client session lifecycle prevents stale key reuse. Residual: mainnet/production paid enablement and independent security audit still out of Phase 7 scope.                                                                                                    |

## R-010 x402 integration mismatch

| Field           | Detail                                                                                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | OKX SDK API, header names, or network config differ from assumptions; paid path fails at listing time.                                                                                                                                   |
| **Probability** | Low–Medium                                                                                                                                                                                                                               |
| **Impact**      | High                                                                                                                                                                                                                                     |
| **Mitigation**  | Official `OKXFacilitatorClient` + `getSettleStatus` wired only in `@agentlint/payments`; ExactEvmScheme buyer; fail-closed missing prod credentials; offline fixtures (43) + dual-service race tests.                                    |
| **Detection**   | `pnpm test:payments` / `pnpm x402:fixture`; ASP + concurrency integration tests.                                                                                                                                                         |
| **Owner**       | `@agentlint/payments` + `apps/api` ASP route                                                                                                                                                                                             |
| **Phase 7**     | Security closure **implemented** (automated). Product-owner manual testnet review **Accepted** (2026-07-15) with real facilitator settlement on X Layer testnet. Mainnet still forbidden. Residual ops risk if credentials/config drift. |

## R-011 Payment replay attacks

| Field           | Detail                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Description** | Attacker reuses a prior payment authorization or idempotency key to obtain free audits.                                                                                                                                                    |
| **Probability** | Low–Medium                                                                                                                                                                                                                                 |
| **Impact**      | High                                                                                                                                                                                                                                       |
| **Mitigation**  | Required Idempotency-Key; unique idempotency hash; unique auth fingerprint + settlement tx; always-on request fingerprint; fencing CAS; settled-only unlock; no public markPaid/forceSettle.                                               |
| **Detection**   | Replay fixtures; dual-worker claim tests; shared-DB race integration test.                                                                                                                                                                 |
| **Owner**       | `payment_intents` + `@agentlint/payments`                                                                                                                                                                                                  |
| **Phase 7**     | Security closure **implemented** offline; product-owner live payment review **Accepted** (2026-07-15). Client session reset prevents accidental key/body mismatch. Residual: independent security audit before production paid enablement. |

## R-012 Secret leakage (product)

| Field           | Detail                                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | API keys, payment payloads, or target secrets appear in git, logs, client bundles, or persisted evidence.                                                                 |
| **Probability** | Low                                                                                                                                                                       |
| **Impact**      | Critical                                                                                                                                                                  |
| **Mitigation**  | Credentials only to official OKX client; never in DB/logs/error responses/browser; payment-specific leakage tests with sentinels; request_snapshot strips payment fields. |
| **Detection**   | `payment-leakage` unit tests; fixture 41; architecture isolation tests.                                                                                                   |
| **Owner**       | platform-wide + `@agentlint/payments`                                                                                                                                     |

## R-013 Database exposure

| Field           | Detail                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Misconfigured PostgreSQL publicly reachable or credentials leaked.                                                                     |
| **Probability** | Low                                                                                                                                    |
| **Impact**      | Critical                                                                                                                               |
| **Mitigation**  | Managed DB (Neon/Supabase) with network restrictions; secrets in host env only; least-privilege DB user; no public admin without auth. |
| **Detection**   | Infra alerts; failed auth logs; dependency and config review in Phase 9.                                                               |
| **Owner**       | deployment / `packages/database`                                                                                                       |

## R-014 Public report privacy

| Field              | Detail                                                                                                                                                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | Unlisted reports guessed or sensitive query strings exposed; private findings become public.                                                                                                                                                                                      |
| **Probability**    | Medium                                                                                                                                                                                                                                                                            |
| **Impact**         | High                                                                                                                                                                                                                                                                              |
| **Mitigation**     | Cryptographically unguessable slugs; default visibility unlisted; `noindex`; redact secrets; no full bodies; avoid sensitive query strings in display URL.                                                                                                                        |
| **Detection**      | Access logs; privacy review of sample reports.                                                                                                                                                                                                                                    |
| **Owner**          | reports package + web report pages                                                                                                                                                                                                                                                |
| **Phase 6 status** | **Accepted / closed for Phase 6 product review** — mitigated for public routes (128-bit `public_handle`, unlisted default, private → 404, `X-Robots-Tag: noindex`, redacted public DTO). Residual product privacy hygiene remains ongoing ops practice, not an open Phase 6 gate. |

## R-015 Scope creep

| Field           | Detail                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------- |
| **Description** | Active audits, custom contracts, multi-tenant billing, or other non-goals delay MVP.     |
| **Probability** | High                                                                                     |
| **Impact**      | High                                                                                     |
| **Mitigation**  | Phase gates; explicit non-goals; ADR-003; refuse features not required by current phase. |
| **Detection**   | Phase reports; PR review against PRD.                                                    |
| **Owner**       | project lead / implementers                                                              |

## R-016 Deployment cold start

| Field           | Detail                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Description** | Free-tier hosts sleep; paid A2MCP calls time out during cold starts.                                                   |
| **Probability** | Medium                                                                                                                 |
| **Impact**      | High                                                                                                                   |
| **Mitigation**  | Always-on API host for paid path; health pings; measure p95; avoid serverless for long audits if limits are too short. |
| **Detection**   | Uptime checks; cold-start latency metrics.                                                                             |
| **Owner**       | deployment                                                                                                             |

## R-017 OKX listing delay

| Field           | Detail                                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | ASP review takes longer than expected (docs cite ~24h to two business days).                                                      |
| **Probability** | Medium                                                                                                                            |
| **Impact**      | Critical (campaign timing)                                                                                                        |
| **Mitigation**  | Submit as early as practical (internal target mid-July 2026); keep endpoint stable; prepare rapid fixes; internal checklist only. |
| **Detection**   | Submission tracker (internal docs).                                                                                               |
| **Owner**       | internal launch ops                                                                                                               |

## R-018 Public copy accidentally mentions competition

| Field           | Detail                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| **Description** | Website, metadata, README, badges, or API examples describe AgentLint as a hackathon/competition project. |
| **Probability** | Medium                                                                                                    |
| **Impact**      | High (release-blocking identity defect)                                                                   |
| **Mitigation**  | Public/internal doc split; forbidden dictionary; `pnpm test:public-copy`; release gate.                   |
| **Detection**   | Public-copy scanner CI; manual identity review each phase.                                                |
| **Owner**       | public-copy validation + content authors                                                                  |

## R-019 Design reference copied too closely

| Field           | Detail                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Landing UI clones the WordPress template reference, creating IP risk and generic look.                                                                      |
| **Probability** | Medium                                                                                                                                                      |
| **Impact**      | Medium                                                                                                                                                      |
| **Mitigation**  | `docs/internal/DESIGN_DIRECTION.md`; adopt patterns only; AgentLint brand palette (charcoal, electric lime, off-white); no logo/asset reuse from reference. |
| **Detection**   | Design review in Phase 6.                                                                                                                                   |
| **Owner**       | web UI (Phase 6)                                                                                                                                            |

## R-019b Public AI narrative UX confusion (Phase 6 presentation)

| Field              | Detail                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Description**    | Offline Phase 5 AI narrative is accepted, but public report UI may still present `info` findings as urgent priorities, overuse “health endpoint” wording, or expose internal terms (`findingKey`, prompt-injection mechanics). |
| **Probability**    | Medium                                                                                                                                                                                                                         |
| **Impact**         | Low–Medium (trust/clarity; non-scoring)                                                                                                                                                                                        |
| **Mitigation**     | Phase 6 UI copy: treat severity `info` as optional improvements; prefer “affected endpoint”; hide/simplify internal IDs and security-test jargon for visitors. Does not change Phase 5 AI contract.                            |
| **Detection**      | Product-owner Phase 6 UI review; public-copy scanner for forbidden internal marketing claims.                                                                                                                                  |
| **Owner**          | web UI (Phase 6)                                                                                                                                                                                                               |
| **Phase 5 status** | Non-blocking residual from product-owner sign-off 2026-07-13 (offline mock review accepted).                                                                                                                                   |
| **Phase 6 status** | **Accepted / closed for Phase 6 product and visual review** — mitigated in presentation mapping (info as optional improvement; advisory AI labels; technical details expandable).                                              |

## R-020 Deadline risk

| Field           | Detail                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Internal campaign deadline is tight relative to Phases 1–10.                                                                                |
| **Probability** | High                                                                                                                                        |
| **Impact**      | High                                                                                                                                        |
| **Mitigation**  | Strict phase order; cut non-goals; parallelize only after security gate; early payment SDK spike in Phase 7 planning; submit listing early. |
| **Detection**   | Phase reports; incomplete gates.                                                                                                            |
| **Owner**       | project lead                                                                                                                                |

## R-021 Insufficient legitimate users

| Field           | Detail                                                                                |
| --------------- | ------------------------------------------------------------------------------------- |
| **Description** | Too few real paid audits and reviews after launch.                                    |
| **Probability** | Medium                                                                                |
| **Impact**      | High                                                                                  |
| **Mitigation**  | Free preview; low price; shareable reports/badges; targeted outreach; no fake volume. |
| **Detection**   | Product metrics (paid calls, unique domains, re-audits).                              |
| **Owner**       | launch / growth (internal)                                                            |

## R-022 Custom POST side effects

| Field              | Detail                                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | User-supplied POST body triggers state-changing actions on the target.                                                                                                                                                             |
| **Probability**    | Medium                                                                                                                                                                                                                             |
| **Impact**         | High                                                                                                                                                                                                                               |
| **Mitigation**     | **Phase 3 + hardening:** GET/POST only; body size cap; **POST redirects never auto-followed** (`TARGET_POST_REDIRECT_NOT_ALLOWED`); no silent POST→GET conversion. Public UI notice still Phase 6. Default remains GET in product. |
| **Detection**      | Product copy + audit limitations list; security tests assert single transport call on POST 3xx.                                                                                                                                    |
| **Owner**          | product + orchestrator                                                                                                                                                                                                             |
| **Phase 3 status** | Method/body/POST-redirect mitigated on library path; product default still Phase 4/6.                                                                                                                                              |

## R-023 Misrepresentation as security certification

| Field           | Detail                                                                               |
| --------------- | ------------------------------------------------------------------------------------ |
| **Description** | Users treat readiness score as a formal security audit or guarantee.                 |
| **Probability** | Medium                                                                               |
| **Impact**      | High                                                                                 |
| **Mitigation**  | Disclaimers on site, reports, and API limitations array; careful marketing language. |
| **Detection**   | Content review; support feedback.                                                    |
| **Owner**       | public product copy                                                                  |

---

## Review Cadence

- Update this register at the end of every phase report.
- Promote any **Critical** open risk with incomplete mitigation to phase **Blockers**.

---

## R-024 OpenAPI external reference SSRF

| Field              | Detail                                                                                                                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | OpenAPI or JSON Schema documents can contain `$ref` URLs. A naive parser that auto-fetches external references could turn AgentLint into an SSRF client against internal or metadata hosts.                                             |
| **Probability**    | Medium                                                                                                                                                                                                                                  |
| **Impact**         | Critical                                                                                                                                                                                                                                |
| **Mitigation**     | **Phase 3 implemented:** `assertOpenApiRefAllowed` / `assertOpenApiDocumentRefsSafe` deny `http(s)`, `file://`, and relative external refs; only same-document `#/` pointers allowed. Phase 4 must call this before any document fetch. |
| **Detection**      | Unit tests with malicious external `$ref`; future egress metrics during schema parse.                                                                                                                                                   |
| **Owner**          | `packages/audit-engine` openapi policy                                                                                                                                                                                                  |
| **Phase 3 status** | Mitigated at policy layer (full OpenAPI parser still Phase 4).                                                                                                                                                                          |

## R-025 Persistent XSS through report evidence

| Field           | Detail                                                                                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Target responses or evidence snippets may contain HTML/JS. Rendering them unsafely on public report pages could store and execute XSS in operator or visitor browsers.                                   |
| **Probability** | Medium                                                                                                                                                                                                   |
| **Impact**      | High                                                                                                                                                                                                     |
| **Mitigation**  | Escape all evidence in UI; treat report bodies as untrusted; prefer text/code blocks over `dangerouslySetInnerHTML`; sanitize if HTML is ever required; CSP on web app; do not execute returned scripts. |
| **Detection**   | XSS fixtures in E2E/security tests; code review of report components; CSP violation reports.                                                                                                             |
| **Owner**       | `apps/web` report UI + evidence redaction layer                                                                                                                                                          |

## R-026 npm supply-chain compromise

| Field           | Detail                                                                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Malicious or compromised npm packages (including OKX, AI, or transitive deps) could exfiltrate secrets or alter audit/payment behavior.                                                                                                     |
| **Probability** | Low–Medium                                                                                                                                                                                                                                  |
| **Impact**      | Critical                                                                                                                                                                                                                                    |
| **Mitigation**  | Pin lockfile (`pnpm-lock.yaml`); use `pnpm install --frozen-lockfile` in CI; minimize dependencies; review new deps; prefer official OKX and DeepSeek packages; dependency audit in Phase 9; no postinstall scripts from untrusted sources. |
| **Detection**   | `pnpm audit`; lockfile diffs in review; CI install from frozen lockfile only.                                                                                                                                                               |
| **Owner**       | monorepo maintainers / CI                                                                                                                                                                                                                   |

## R-027 TLS downgrade or invalid certificate handling

| Field           | Detail                                                                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Outbound audit HTTP client might ignore TLS errors or allow insecure protocols, weakening security hygiene findings and enabling MITM against AgentLint itself when scanning targets.                                                       |
| **Probability** | Low–Medium                                                                                                                                                                                                                                  |
| **Impact**      | High                                                                                                                                                                                                                                        |
| **Mitigation**  | **Phase 3 + hardening:** `rejectUnauthorized: true` always; SNI = original hostname with pinned IP; integration test rejects self-signed when openssl available; no insecure agent flags; env `HTTP(S)_PROXY` not used by pinned transport. |
| **Detection**   | Config review; pinned-transport integration tests; no insecure agent flags in production path.                                                                                                                                              |
| **Owner**       | `packages/audit-engine` safe HTTP client                                                                                                                                                                                                    |

## R-028 Sensitive target data sent to DeepSeek

| Field              | Detail                                                                                                                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description**    | Full response bodies, secrets, payment payloads, or PII from targets could be included in AI enrichment prompts.                                                                                                     |
| **Probability**    | Medium                                                                                                                                                                                                               |
| **Impact**         | High                                                                                                                                                                                                                 |
| **Mitigation**     | **Phase 5 implemented:** sanitized AI input (no raw bodies/headers); evidence type labels only; `looksSensitive` + `assertAiPayloadContainsNoSecrets`; no raw prompt persistence; no payment/env secrets in payload. |
| **Detection**      | Unit tests on context builder; cost/token metrics; offline `pnpm ai:review` secret scan (product-owner accepted 2026-07-13).                                                                                         |
| **Owner**          | `@agentlint/ai-enrichment`                                                                                                                                                                                           |
| **Phase 5 status** | Mitigated for offline/library path; public report composition remains Phase 6.                                                                                                                                       |

## R-029 ReDoS in secret and leakage detection regex

| Field           | Detail                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Description** | Pathological regexes for secret or stack-trace detection can hang the Node event loop when evaluating large or crafted responses (Regular Expression Denial of Service). |
| **Probability** | Medium                                                                                                                                                                   |
| **Impact**      | High                                                                                                                                                                     |
| **Mitigation**  | Prefer linear-time matchers; bound input size before regex; avoid nested quantifiers; add timeouts/budget per check; fuzz regex suite in Phase 4.                        |
| **Detection**   | ReDoS-oriented unit tests; audit latency SLO; CPU spike alerts.                                                                                                          |
| **Owner**       | `packages/audit-engine` leakage checks                                                                                                                                   |

## R-030 Operator surface abuse or token leakage

| Field           | Detail                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Stolen or weak `OPERATOR_TOKEN` could pause intake, alter denylist, or run retention; token might leak via logs, browser, or public docs.                                                               |
| **Probability** | Medium                                                                                                                                                                                                  |
| **Impact**      | High                                                                                                                                                                                                    |
| **Mitigation**  | **Phase 8:** surface disabled without ≥32-char token; constant-time auth; 404 anti-enumeration; no-store/noindex; rate limit; never log Authorization; no `NEXT_PUBLIC` token; network ACL recommended. |
| **Detection**   | Operator events; failed auth rate limits; architecture tests forbid web import of operator routes.                                                                                                      |
| **Owner**       | `apps/api` internal operations                                                                                                                                                                          |

## R-031 Operational pause misconfiguration

| Field           | Detail                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Operator leaves free/paid intake or execution paused unintentionally, blocking product or delaying settled audits.                                            |
| **Probability** | Medium                                                                                                                                                        |
| **Impact**      | Medium                                                                                                                                                        |
| **Mitigation**  | DB-backed controls with CAS version; operator audit log; metrics expose control flags; settled payments continue reconciliation; status/report reads stay up. |
| **Detection**   | `agentlint_control_flag` metrics; operator events `control_changed`; readiness still healthy so health checks do not hide pause.                              |
| **Owner**       | operations / on-call                                                                                                                                          |

## R-032 Misleading readiness from hygiene Grade A (404/500)

| Field           | Detail                                                                                                                                                                                                                                                                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Clean 404/500 responses can score ~96 / Grade A under score-v1.1 (reliability −15 only). If the report hero treats grade as readiness, users conclude the endpoint is production-ready when it is unavailable.                                                                                                                                     |
| **Probability** | High (observed in manual paid audit review)                                                                                                                                                                                                                                                                                                        |
| **Impact**      | High (product correctness / trust)                                                                                                                                                                                                                                                                                                                 |
| **Mitigation**  | Separate deterministic `endpointOutcome` + `readinessVerdict`; primary hero shows verdict; score labeled **Response hygiene** when not ready; status-specific finding copy; share/status/DTO use same fields; AI forbidden from setting outcome/verdict; legacy derive at read time without score rewrite. **score-v1.1 numeric model unchanged.** |
| **Detection**   | Unit/fixture tests for 404/500 → `not_ready`; public-copy / share summary tests reject “Grade A readiness”; report hero presentation tests.                                                                                                                                                                                                        |
| **Owner**       | `@agentlint/shared` endpoint-outcome + web report hero + public DTO                                                                                                                                                                                                                                                                                |
| **Status**      | Mitigated in code; Phase 8 product-owner report-hero re-review **PASS** (2026-07-15); Phase 8 **ACCEPTED**.                                                                                                                                                                                                                                        |

## R-033 API worker co-location capacity and restart risk

| Field           | Detail                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | MVP runs audit and payment workers inside the API process. Rolling restarts or memory pressure can pause outbound audits and reconciliation until the new process claims leases. Horizontal multi-replica without capacity testing amplifies outbound load and noise.                                                                                                                                     |
| **Probability** | Medium                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Impact**      | Medium                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Mitigation**  | **Phase 9-B:** enforce **API replica count = 1** for MVP; `START_WORKERS=true` default; Redis job leases + orphan recovery + payment fencing; graceful SIGTERM with readiness drain (`ProcessLifecycle`); document future `START_WORKERS=false` + dedicated worker. **Phase 9-D:** operator restart/recovery test plan in `docs/internal/PHASE_9_STAGING_PREP.md` §9 (not executed until staging exists). |
| **Detection**   | Stale worker heartbeats; queue depth alerts; settled-without-audit counts; packaging/readiness drain unit tests; staging R-033 procedure.                                                                                                                                                                                                                                                                 |
| **Owner**       | `apps/api` + Phase 9 ops                                                                                                                                                                                                                                                                                                                                                                                  |
| **Phase 9**     | **Partially mitigated with evidence** (leases + shutdown + replica policy + packaging + staging plan). **Not closed** until product owner runs staging restart/recovery smoke. Do not claim closed without that evidence.                                                                                                                                                                                 |

## R-034 Missing production packaging artifacts

| Field           | Detail                                                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Repository lacks Dockerfiles/host manifests at Phase 9 planning start, increasing risk of ad-hoc production images or secret leakage in hand-built deploys.                                                                      |
| **Probability** | Low after 9-B (was Medium)                                                                                                                                                                                                       |
| **Impact**      | High if secrets baked into images or wrong start commands omit workers.                                                                                                                                                          |
| **Mitigation**  | **Phase 9-B delivered:** multi-stage `docker/Dockerfile.{api,web,migrate}`, `.dockerignore`, packaging compose, `pnpm packaging:validate` / inspect, non-root, no `.env` in images, migrate one-shot, documented start commands. |
| **Detection**   | `pnpm packaging:validate`; image inspect for non-root + forbidden secret filenames.                                                                                                                                              |
| **Owner**       | Phase 9 deployment                                                                                                                                                                                                               |
| **Status**      | **Mitigated in packaging** — residual: host-specific deploy not yet run; not a production deploy.                                                                                                                                |

## R-035 Production configuration drift (CORS, CSP, proxy, origins)

| Field           | Detail                                                                                                                                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Staging/production mis-set `CORS_ORIGINS`, `TRUST_PROXY`, or CSP `connect-src` can break clients or allow IP spoofing for rate limits; localhost-only CSP blocked real API calls.                                                                                            |
| **Probability** | Medium                                                                                                                                                                                                                                                                       |
| **Impact**      | High (availability / abuse accounting)                                                                                                                                                                                                                                       |
| **Mitigation**  | `docs/ENV_PRODUCTION.md` + `.env.production.example` + `.env.staging.example`; CSP builds connect-src from `NEXT_PUBLIC_API_BASE_URL`; `pnpm staging:config:check` rejects localhost/non-HTTPS/wildcard CORS/misaligned API origins; smoke checklist + `pnpm staging:smoke`. |
| **Detection**   | Config check; post-deploy smoke; browser console CSP reports; rate-limit anomaly review.                                                                                                                                                                                     |
| **Owner**       | web + api deploy config                                                                                                                                                                                                                                                      |
| **Status**      | **Partially mitigated** (Phase 9-D tooling ready); full closure after product-owner staging smoke.                                                                                                                                                                           |

## R-036 Supply-chain / dependency vulnerabilities

| Field           | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Description** | Critical/high CVEs in npm deps or base OS packages in production images can block Phase 9 acceptance or enable RCE/DoS/SQLi if reachable.                                                                                                                                                                                                                                                                                                                                                                                    |
| **Probability** | Medium                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Impact**      | High                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Mitigation**  | **Phase 9-C:** `pnpm audit` (0 high/critical after drizzle-orm 0.45.2 + `ws` override); runtime images strip npm/corepack; `apt-get upgrade` in Docker runtime stages; SBOMs + `docs/internal/DEPENDENCY_AUDIT.md`; Trivy local scan path.                                                                                                                                                                                                                                                                                   |
| **Detection**   | `pnpm audit`; `pnpm supply-chain:scan-images`; CI frozen-lockfile install.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Owner**       | monorepo maintainers + Phase 9 ops                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Status**      | **Partially mitigated / residual accepted temporarily** — app npm high/critical closed (0 open); final Trivy (DB 2026-07-15) shows **0 app-layer C/H** on api/web/migrate; **21 OS-layer C/H** with **no Debian fix** (`apt` fully upgraded). Temporary acceptance in DEPENDENCY_AUDIT (owner eng/ops, expire **2026-10-16** or next base-image DSA). Moderate npm residuals remain. **Do not claim OS CVEs fixed.** Phase 9-D: rebuild/rescan commands retained (`pnpm packaging:build` + `pnpm supply-chain:scan-images`). |

## R-037 Strong-copyleft / unknown licenses in web wallet stack

| Field           | Detail                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Description** | Transitive `ua-parser-js` reports AGPL-3.0-or-later; some MetaMask packages report Unknown license metadata via `pnpm licenses`.                                                                                                                                                                                                                                                                             |
| **Probability** | Medium (compliance, not runtime exploit)                                                                                                                                                                                                                                                                                                                                                                     |
| **Impact**      | Medium–High for commercial redistribution obligations                                                                                                                                                                                                                                                                                                                                                        |
| **Mitigation**  | Documented in `THIRD_PARTY_NOTICES.md` + DEPENDENCY_AUDIT; product-owner/legal review required before external binary distribution; not a runtime CVE.                                                                                                                                                                                                                                                       |
| **Detection**   | `pnpm licenses list`; SBOM license inventory.                                                                                                                                                                                                                                                                                                                                                                |
| **Owner**       | product-owner + counsel                                                                                                                                                                                                                                                                                                                                                                                      |
| **Status**      | **OPEN** for product-owner/legal review. Reconfirmed: `ua-parser-js` via RainbowKit (web final image path); MetaMask Unknown metadata (web connectors); sharp host/dev metadata (not API image primary). **Does not block Phase 9-C or staging (9-D)**; **blocks external binary redistribution / final commercial launch** until PO/legal explicit resolve/accept. No legal conclusion in engineering docs. |
