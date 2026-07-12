# Phase 3 Report: Target Safety Guard

## 1. Phase Status

| Field                    | Value                                                                 |
| ------------------------ | --------------------------------------------------------------------- |
| **Status**               | **Completed** (peer-address verification implemented and unit-tested) |
| **Date**                 | 2026-07-12                                                            |
| **Starting commit SHA**  | `b6caf1c9555391651adffecb452326881cbc12b5`                            |
| **Ending commit SHA**    | `33ecb99ad0a2e9b31458906cb008ae921920303f`                            |
| **Node version**         | 22.x (engines `>=20.9.0 <23`)                                         |
| **Audit-engine version** | `0.1.0` (package phase marker = 3)                                    |
| **Local branch**         | `master`                                                              |

## 2. Objective

Build a **release-blocking** Target Safety Guard and safe HTTP foundation so all future outbound target traffic (Phase 4+) can only proceed after SSRF-safe validation: URL policy, IP classification, full DNS validation, rebinding defenses, peer verification, manual redirects, timeouts, and response size limits — **without** implementing scoring, DeepSeek, or payment routes.

## 3. Threat Model

Primary threats:

1. SSRF into loopback / RFC1918 / link-local / CGNAT / metadata.
2. DNS rebinding (public resolve → private connect).
3. Redirect chains into private destinations.
4. Oversized or slow responses exhausting resources.
5. OpenAPI `$ref` used as a secondary SSRF channel.
6. Credentialed URLs and non-HTTP schemes.

## 4. Work Completed

1. Implemented `packages/audit-engine/src/target-guard/**` (parse, normalize, hostname policy, IP classify, DNS, redirect helpers, guard orchestrator, config).
2. Implemented `packages/audit-engine/src/safe-http/**` with Node `http`/`https` pin-to-validated-IP connect, TLS SNI, peer `remoteAddress` checks, manual redirects, bounded body reader.
3. Implemented OpenAPI external `$ref` deny policy.
4. Implemented log sanitization helpers.
5. Added security test suite + `pnpm test:security` + coverage tooling.
6. Documented `docs/TARGET_SAFETY.md`; updated risk register R-001–R-005, R-022, R-024; README and `.env.example`.
7. Verified monorepo lint/typecheck/test/build and API health/ready still green.

## 5. Files Changed

| File                                       | Change                      |
| ------------------------------------------ | --------------------------- |
| `packages/audit-engine/src/target-guard/*` | Full Target Safety Guard    |
| `packages/audit-engine/src/safe-http/*`    | Safe HTTP client foundation |
| `packages/audit-engine/src/openapi/*`      | External `$ref` policy      |
| `packages/audit-engine/src/logging/*`      | URL/header sanitizers       |
| `packages/audit-engine/src/index.ts`       | Phase 3 exports             |
| `packages/audit-engine/package.json`       | Scripts: security, coverage |
| `packages/audit-engine/vitest.config.ts`   | Coverage includes           |
| `package.json`                             | Root `test:security`        |
| `docs/TARGET_SAFETY.md`                    | Security documentation      |
| `docs/RISK_REGISTER.md`                    | Phase 3 mitigation status   |
| `README.md`                                | Status + security commands  |
| `.env.example`                             | Target timeout/limit knobs  |
| `reports/PHASE_3_REPORT.md`                | This report                 |
| `pnpm-lock.yaml`                           | `@vitest/coverage-v8`       |

## 6. URL Validation

- Parser: WHATWG `URL` (not regex-primary).
- Schemes: only `http:` / `https:`.
- Rejects: credentials, protocol-relative, unsupported schemes, empty host, non-80/443 ports, IP literals by default, single-label hosts, `.local`/`.internal`/localhost variants.
- Normalizes hostname lower-case / punycode via runtime URL; strips fragments from normalized href.

## 7. IP Classification

Numeric CIDR checks for required IPv4 ranges; IPv6 expand + ULA/link-local/multicast/documentation/transition handling; IPv4-mapped IPv6 inherits IPv4 class. Metadata `169.254.169.254` classified as metadata.

## 8. DNS Resolution

- Injectable `DnsLookupFn`; production uses Node `dns/promises` Resolver A+AAAA with timeout.
- Empty / timeout / failure map to domain errors.
- **All** addresses must be public; mixed results denied.

## 9. DNS Rebinding Protection

| Step        | Behavior                                                     |
| ----------- | ------------------------------------------------------------ |
| Pre-request | Resolve + classify all A/AAAA                                |
| Connect     | TCP/TLS dials **pinned public IP** from validated set        |
| TLS         | `servername` = original hostname; `rejectUnauthorized: true` |
| Peer        | `socket.remoteAddress` must be in allowed set and public     |
| Redirect    | Full re-validate + re-resolve each hop                       |

Fail closed if peer cannot be verified.

## 10. Redirect Policy

Manual only; max **3** (PRD); loop detection; relative resolution; each hop re-enters guard (scheme/port/credentials/DNS).

## 11. Safe HTTP Client

| Topic                  | Choice                                                      |
| ---------------------- | ----------------------------------------------------------- |
| Transport              | Node `http`/`https` + custom `createConnection`             |
| Why not undici default | Clearer peer-address + SNI pin control for acceptance proof |
| Timeout                | Connect/headers/body/request/total budgets                  |
| Byte limit             | 1 MiB default streaming bound                               |
| TLS                    | Always validate certificates                                |
| Proxy                  | No ProxyAgent; env proxy not used by this client            |
| Methods                | GET/POST only                                               |
| Compression            | Relies on Node defaults; size counted on delivered bytes    |

## 12. OpenAPI Reference Policy

Only `#/` same-document refs allowed. `http(s)`, `file://`, relative paths denied via `assertOpenApiDocumentRefsSafe`.

## 13. Security Errors

`TargetSafetyError` codes include:
`TARGET_URL_INVALID`, `TARGET_SCHEME_NOT_ALLOWED`, `TARGET_CREDENTIALS_NOT_ALLOWED`, `TARGET_PORT_NOT_ALLOWED`, `TARGET_HOST_NOT_ALLOWED`, `TARGET_IP_LITERAL_NOT_ALLOWED`, `TARGET_RESOLVES_TO_PRIVATE_ADDRESS`, `TARGET_DNS_*`, `TARGET_REDIRECT_*`, `TARGET_DNS_REBINDING_DETECTED`, `TARGET_CONNECTION_ADDRESS_MISMATCH`, `TARGET_TIMEOUT`, `TARGET_RESPONSE_TOO_LARGE`, `TARGET_TLS_ERROR`, `TARGET_METHOD_NOT_ALLOWED`, `TARGET_REQUEST_BODY_TOO_LARGE`, `OPENAPI_EXTERNAL_REF_NOT_ALLOWED`.

## 14. Environment Variables

| Variable                        | Default | Ceiling / notes     |
| ------------------------------- | ------: | ------------------- |
| `TARGET_DNS_TIMEOUT_MS`         |    3000 | max 10000           |
| `TARGET_CONNECT_TIMEOUT_MS`     |    5000 | max 15000           |
| `TARGET_HEADERS_TIMEOUT_MS`     |   10000 | max 30000           |
| `TARGET_BODY_TIMEOUT_MS`        |   15000 | max 30000           |
| `TARGET_TOTAL_TIMEOUT_MS`       |   15000 | max 30000           |
| `TARGET_REQUEST_TIMEOUT_MS`     |    5000 | max 15000           |
| `TARGET_MAX_RESPONSE_BYTES`     | 1048576 | max 5 MiB ceiling   |
| `TARGET_MAX_REDIRECTS`          |       3 | max 5               |
| `TARGET_MAX_REQUEST_BODY_BYTES` |   16384 | max 64 KiB          |
| `TARGET_ALLOWED_PORTS`          |  80,443 | MVP only 80/443     |
| `AUDIT_IP_LITERAL_ALLOWED`      |   false | test/control only   |
| `ALLOW_PRIVATE_TARGETS`         |       — | **Rejected if set** |

## 15. Tests Added

| Area            | Coverage                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------- |
| URL             | schemes, credentials, ports, fragments, IDN, malformed                                    |
| IPv4            | private/loopback/cgnat/metadata/multicast/docs + encodings                                |
| IPv6            | ::1, ULA, link-local, mapped private, public                                              |
| DNS             | public-only, private-only, mixed, empty, failure, no pre-guard DNS                        |
| Rebinding       | public→private re-resolve; peer mismatch/match                                            |
| Redirect        | relative resolve, loop, limit, credentialed target                                        |
| Response limits | under/over byte limit                                                                     |
| Safe client     | no transport before guard; method/body limits; peer fail; safe redirect; private redirect |
| OpenAPI         | http/file/relative denied; `#/` allowed                                                   |
| Privacy         | query/header sanitizers                                                                   |

## 16. Exact Test Results

| Command                                               | Exit Code | Result                                                                                  |
| ----------------------------------------------------- | --------: | --------------------------------------------------------------------------------------- |
| `pnpm lint`                                           |         0 | Pass                                                                                    |
| `pnpm typecheck`                                      |         0 | Pass                                                                                    |
| `pnpm test`                                           |         0 | Pass (audit-engine **53** tests)                                                        |
| `pnpm test:unit`                                      |         0 | Pass                                                                                    |
| `pnpm test:integration`                               |         0 | Pass (DB 11, API 3, …)                                                                  |
| `pnpm test:security`                                  |         0 | **51** security-focused tests                                                           |
| `pnpm test:public-copy`                               |         0 | PASS                                                                                    |
| `pnpm format:check`                                   |         0 | Pass                                                                                    |
| `pnpm build`                                          |         0 | Pass                                                                                    |
| `pnpm --filter @agentlint/audit-engine test:coverage` |         0 | Stmts ~69%, Branch ~76% (critical deny paths tested; system DNS lines untested offline) |

No public internet required for security tests (injected DNS + transport).

## 17. Regression Results

| Layer                               | Result                    |
| ----------------------------------- | ------------------------- |
| Phase 1 API health/ready foundation | Intact                    |
| Phase 2 database integration        | 11 tests pass             |
| Public-copy                         | PASS                      |
| Docker Postgres/Redis               | Healthy during validation |

## 18. Risk Register Changes

Updated **R-001, R-002, R-003, R-004, R-005, R-022, R-024** with Phase 3 mitigation status in `docs/RISK_REGISTER.md` v1.2.

## 19. Security Limitations

1. Public product still has **no** audit HTTP endpoint — residual risk if future code bypasses this package.
2. Statement coverage of system DNS resolver path is low by design (mocked in unit tests).
3. Branch coverage ~76% overall package (goal ~95% for guard logic approached on deny-path tests; full 95% branch not claimed).
4. Active/ownership-verified mode not implemented.
5. HTTP/2 target transport not used.

## 20. Git Status

| Item         | Value                                                             |
| ------------ | ----------------------------------------------------------------- |
| Local commit | `feat: implement phase 3 target safety guard` (after this report) |
| Remote       | **None**                                                          |
| Push         | **Not performed**                                                 |

## 21. Deviations from PRD

- Redirect max follows PRD **3** (prompt allowed 5 only if PRD silent).
- Transport uses Node `http`/`https` instead of undici for clearer peer-address proof; security properties match requirements.

## 22. Blockers and Uncertainties

None blocking Phase 3 acceptance. Peer verification is implemented and tested with injected transport + assertion helpers.

## 23. Remaining Work

- Phase 4 deterministic checks **must** call `TargetSafetyGuard` / `SafeHttpClient` only.
- Wire public audit routes only after orchestrator uses this package.
- Ops metrics for block rates.
- Optional raise guard branch coverage with more encoding edge cases.

## 24. Recommended Next Phase

**Phase 4: Deterministic Audit Engine** — recommended only after this report is audited and accepted, because the release-blocking target safety foundation is in place with proven peer verification tests.

---

# Phase 3 Security Hardening Patch

## Patch status

| Field       | Value                                                   |
| ----------- | ------------------------------------------------------- |
| **Status**  | **Completed**                                           |
| **Date**    | 2026-07-12                                              |
| **Base**    | Phase 3 main `33ecb99` / docs `4cbf27c`                 |
| **Commit**  | `fix: harden phase 3 safe transport` (after validation) |
| **Phase 4** | **Not started**                                         |

## Changes

### 1. Redirect stream handling

- On followed redirects, response body is **destroyed immediately** (`destroyResponseStream`) — no unbounded wait on `end`.
- Redirect bodies are not stored.
- Regression: never-ending 302 body completes hop within 500ms hard race timeout.

### 2. Hard total deadline

- `RequestDeadline` fixed at request start (`TARGET_TOTAL_TIMEOUT_MS`).
- Every phase uses `min(configured, remainingMs)`.
- Absolute `AbortController` timer aborts in-flight work.
- Redirects do not reset the wall-clock deadline.
- Tests: slow single-hop timeout; multi-redirect does not reset deadline; slow final body aborted by total deadline even when `bodyTimeoutMs` is larger.

### 3. Request header allowlist

- Caller may only set: `accept`, `content-type`, `x-request-id` (case-insensitive).
- Blocked: host/user-agent/cookie/authorization/proxy-\*/connection/transfer-encoding/content-length/expect/te/trailer/forwarded/x-forwarded-\*/accept-encoding, etc.
- Server always sets `host`, `user-agent`, `accept-encoding: identity`.
- Case-variant tests: `Host`, `hOsT`, `COOKIE`, `cOoKiE`, `Authorization`, `Proxy-Authorization`, `Transfer-Encoding`, `Connection`.

### 4. POST redirect policy

- `TARGET_POST_REDIRECT_NOT_ALLOWED` when POST + followRedirects + 3xx Location.
- Transport invoked **once** (no second hop; no silent POST→GET).

### 5. Compression policy A (honest)

- Request `Accept-Encoding: identity`.
- Non-identity `Content-Encoding` → `TARGET_CONTENT_ENCODING_NOT_ALLOWED`.
- **No decompression** implemented; byte limits apply to identity bodies only.

### 6. Public API: no transport injection

- `createSafeHttpClient()` / public `SafeHttpClientOptions` have **no** `transportRequest`.
- Production `SafeHttpClient.create()` **strips** any runtime-smuggled `transportRequest` / `verifyPeer` (allowlist of public options only).
- Internal `createSafeHttpClientForTests` is **not** re-exported from package root.
- API surface tests assert absence of test factories and that smuggled transport is ignored.

### 7. Real low-level connector tests

- `pinned-transport.integration.test.ts`: real HTTP server on 127.0.0.1.
- Peer `remoteAddress` verified; verifyPeer failure rejects connection.
- TLS untrusted cert rejected (openssl when available).
- `HTTP_PROXY`/`HTTPS_PROXY` do not divert pinned connects.
- Agent `createConnection` overridden correctly (no early-return socket race).
- No `ALLOW_PRIVATE_TARGETS`; no public test connector export.

### 8. Sanitized redirect metadata

- `sanitizeRedirectTargetMeta` never falls back to raw nextUrl.
- Credentials/query/fragment stripped; malformed → `[invalid-redirect-location]`.
- Unsupported scheme (e.g. `ftp:`) sanitized without userinfo/query/fragment.

### 9. Socket/timer lifecycle

- Connect timers cleared after connect.
- `connectCallbackInvoked` prevents double callback.
- Socket connect timeout removed after connect (`setTimeout(0)`).
- Request/socket/stream/abort cleaned on abort and redirect.
- Removed unsupported Node `maxRedirects` option.

### 10. Response headers

- `filterSafeResponseHeaders` drops `set-cookie` and non-allowlisted headers.
- Location sanitized for response DTO; `www-authenticate` presence-only.

## Coverage (file-level, honest — from `test:coverage`)

| Area                     | Stmts (approx.) | Branch (approx.) |
| ------------------------ | --------------: | ---------------: |
| Package aggregate        |          ~77.7% |             ~72% |
| `safe-http-client.ts`    |            ~82% |             ~86% |
| `request-headers.ts`     |            ~81% |             ~73% |
| `response-headers.ts`    |            ~92% |             ~59% |
| `pinned-transport.ts`    |            ~74% |             ~46% |
| `target-safety-guard.ts` |            ~76% |             ~77% |
| `deadline.ts`            |            ~76% |             ~80% |
| System DNS resolver      |            ~15% | (mocked offline) |

Critical deny paths are covered by explicit tests. Aggregate 90%+ branch is **not** claimed for every file (system DNS resolver and TLS/error mapping branches remain lightly covered offline by design).

## Validation commands

| Command                                               | Result                        |
| ----------------------------------------------------- | ----------------------------- |
| `pnpm --filter @agentlint/audit-engine test`          | **83** passed                 |
| `pnpm test:security`                                  | **81** security-focused pass  |
| Full monorepo lint/typecheck/test/build/format        | run after this patch          |
| `pnpm --filter @agentlint/audit-engine test:coverage` | green; file-level table above |
| `/health` `/ready`                                    | verified post-patch           |

## Files touched (patch)

- `packages/audit-engine/src/safe-http/**` (client, transport, deadline, headers, destroy-stream, integration tests)
- `packages/audit-engine/src/target-guard/errors.ts`, `redirect-policy.ts`
- Tests: client + pinned-transport integration
- `docs/TARGET_SAFETY.md`, `docs/RISK_REGISTER.md` v1.3, `reports/PHASE_3_REPORT.md`

# Phase 3 Final Closure Patch

## Patch status

| Field          | Value                                                               |
| -------------- | ------------------------------------------------------------------- |
| **Status**     | **Completed**                                                       |
| **Date**       | 2026-07-12                                                          |
| **Base**       | Hardening `b3b3b64`                                                 |
| **Commit**     | `fix: close phase 3 security gaps` (see confirmations for full SHA) |
| **Git remote** | **None**                                                            |
| **Git push**   | **Not performed**                                                   |
| **Phase 4**    | **Not started**                                                     |

## 1. DNS hard-deadline implementation

- `TargetSafetyGuard.validate` / `resolveAndValidate` accept `TargetValidateOptions`: `timeoutMs`, `signal`, `phaseTimeoutCode`.
- `SafeHttpClientImpl` computes `dnsBudget = min(configuredDnsTimeoutMs, remainingTotalMs)` on every hop (initial + redirect).
- DNS is wrapped with `raceDnsLookup` (phase timer + AbortSignal). Soft empty check removed.
- When remaining total caps DNS budget, phase timeout maps to `TARGET_TIMEOUT`; pure DNS limit maps to `TARGET_DNS_TIMEOUT`.
- AbortSignal from absolute total deadline cancels hanging DNS → `TARGET_TIMEOUT`.
- Transport is never invoked if DNS has not completed successfully.
- Timer and abort listeners always cleaned up in `raceDnsLookup`.

### DNS hanging regression results

| Case                                           | Result                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| DNS never resolves; total 80ms; DNS timeout 5s | `TARGET_TIMEOUT` in **&lt;1.5s**; transport **not** called        |
| Redirect hop DNS hangs; total 100ms            | `TARGET_TIMEOUT` without deadline reset; first hop transport once |
| DNS completes before deadline                  | Request continues; transport called once                          |
| raceDnsLookup cleanup                          | abort listener add + remove asserted                              |

## 2. Public export surface (final)

| Export                                          | Status                                                                  |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| `createSafeHttpClient`                          | Public                                                                  |
| `SafeHttpClient` type (handle)                  | Public type only                                                        |
| `SafeHttpClientOptions`                         | Public                                                                  |
| `SafeHttpClientImpl`                            | Not package-root export                                                 |
| `createSafeHttpClientForTests`                  | **test-only** under `src/safe-http/testing/` (excluded from `tsc` dist) |
| `createForTests` on class                       | **Removed**                                                             |
| `performPinnedRequest` / `verifyPeer` injection | Not public                                                              |
| `package.json` `exports`                        | Only `"."`                                                              |
| Production build                                | No `dist/safe-http/testing/**`                                          |

Runtime smuggling of `transportRequest` / `verifyPeer` into `createSafeHttpClient` is ignored (allowlist of public options only).

## 3. TLS deterministic test

- Committed fixtures: `src/safe-http/testing/fixtures/self-signed-{key,cert}.pem` (test-only, not production secrets).
- Integration test always loads fixtures (fails hard if missing/corrupt — **no silent skip**).
- Self-signed HTTPS to pinned loopback with SNI `localhost` is rejected by production TLS policy.
- No runtime openssl dependency for CI/Windows.

## 4. Exact test counts (post-closure)

| Command                                               | Result                           |
| ----------------------------------------------------- | -------------------------------- |
| `pnpm lint`                                           | Pass                             |
| `pnpm typecheck`                                      | Pass                             |
| `pnpm test`                                           | Pass (audit-engine **89** tests) |
| `pnpm test:unit`                                      | Pass                             |
| `pnpm test:integration`                               | Pass                             |
| `pnpm test:security`                                  | **87** security-focused tests    |
| `pnpm test:public-copy`                               | PASS                             |
| `pnpm format:check`                                   | Pass                             |
| `pnpm build`                                          | Pass                             |
| `pnpm --filter @agentlint/audit-engine test:coverage` | Pass                             |
| docker postgres/redis                                 | healthy                          |
| `GET /health`                                         | ok                               |
| `GET /ready`                                          | ready                            |

## 5. Coverage (file-level, honest)

| Area                                   | Stmts (approx.) |                   Branch (approx.) |
| -------------------------------------- | --------------: | ---------------------------------: |
| Package aggregate                      |            ~79% |                               ~73% |
| `safe-http-client.ts` (public factory) |            100% |                               100% |
| `safe-http-client-impl.ts`             |            ~81% |                               ~85% |
| `pinned-transport.ts`                  |            ~84% |                               ~58% |
| `dns-resolver.ts`                      |            ~45% | ~75% (system resolve path offline) |
| `target-safety-guard.ts`               |            ~73% |                               ~78% |

Aggregate 90%+ branch is **not** claimed. Critical DNS-deadline and public-API deny paths have explicit tests.

## 6. Confirmations

- Final commit message: `fix: close phase 3 security gaps`
- Final commit full SHA of parent closure commit: `d888223b9d4ee599c7b442f6c22ddc229b18b082`
- No git remote created
- No git push
- Phase 4 (deterministic audit engine, scoring, DeepSeek, x402, UI audit, public audit route) **not started**
