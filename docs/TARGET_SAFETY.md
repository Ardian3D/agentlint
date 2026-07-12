# Target Safety Guard

- **Package:** `@agentlint/audit-engine`
- **Phase:** 3 (release-blocking)
- **PRD:** v1.1 §24

## 1. Threat model

AgentLint accepts untrusted target URLs from builders and (later) performs outbound HTTP checks. Without strict controls, the service becomes:

1. An **SSRF** proxy into cloud metadata, VPC, or localhost services.
2. A **redirect-based** bypass into private networks.
3. A **DNS rebinding** victim (public on resolve, private on connect).
4. A **resource exhaustion** tool via huge/slow responses.
5. An **OpenAPI `$ref` fetcher** that pulls arbitrary remote or file content.

Phase 3 implements the **only** safe path for validating targets and (foundationally) performing outbound HTTP. Phase 4 deterministic checks must call this package; they must not open sockets directly.

## 2. SSRF protection summary

| Control                                                 | Status      |
| ------------------------------------------------------- | ----------- |
| Scheme allowlist `http:` / `https:` only                | Implemented |
| Embedded credentials rejected                           | Implemented |
| Ports 80/443 only                                       | Implemented |
| Hostname blocklist + suffix policy                      | Implemented |
| IP classification (IPv4/IPv6)                           | Implemented |
| All DNS answers validated (mixed public/private → deny) | Implemented |
| IP literals rejected by default                         | Implemented |
| Redirect manual re-validation                           | Implemented |
| Connect to pre-validated public IP only                 | Implemented |
| Peer `remoteAddress` verification                       | Implemented |
| TLS `rejectUnauthorized: true`                          | Implemented |
| No env proxy agent                                      | Implemented |
| Response size + timeout limits                          | Implemented |
| OpenAPI external `$ref` denied                          | Implemented |

## 3. Blocked network ranges

### IPv4 (non-exhaustive of string forms; classification is numeric)

- `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`
- `169.254.0.0/16` (includes metadata `169.254.169.254`)
- `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.168.0.0/16`
- `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`
- `224.0.0.0/4`, `240.0.0.0/4`, broadcast

### IPv6

- Unspecified `::`, loopback `::1`
- Unique local `fc00::/7`, link-local `fe80::/10`, multicast `ff00::/8`
- Documentation `2001:db8::/32`
- Transition/reserved surfaces (Teredo `2001:0::/32`, 6to4 `2002::/16`) treated non-public
- **IPv4-mapped** addresses inherit IPv4 classification (`::ffff:10.0.0.1` → private)

### Hostnames

- `localhost`, `*.localhost`, `*.local`, `*.internal`
- Known metadata aliases (`metadata`, `metadata.google.internal`, …)
- Single-label hosts (no dot), non-IP

## 4. DNS validation

1. Resolve **A and AAAA** (injectable resolver for tests).
2. If **any** address is non-public → **deny entire target**.
3. Empty result → `TARGET_DNS_EMPTY`.
4. Timeout → `TARGET_DNS_TIMEOUT`.
5. Failure → `TARGET_DNS_RESOLUTION_FAILED` (no raw resolver dump to clients).

There is **no** “pick the public one and ignore private” behavior.

## 5. DNS rebinding protection

Timing:

1. **Before request:** resolve + classify all addresses.
2. **Connect:** dial a **pinned public IP** from the validated set (not a second unvalidated OS lookup for the TCP connect host).
3. **TLS:** `servername` / SNI remains the **original hostname** (certificate validation stays correct).
4. **Peer check:** `socket.remoteAddress` must match an allowed public address.
5. **Redirects:** full re-parse + re-resolve + re-validate before the next hop (no cached trust across hops).

If peer verification cannot run, the client **fails closed**.

## 6. Peer-address validation

`TargetSafetyGuard.assertPeerAddressAllowed(peer, allowed[])`:

- Exact match against validated set (including `::ffff:` v4-mapped forms).
- Re-classifies peer; non-public → `TARGET_DNS_REBINDING_DETECTED` / mismatch errors.

## 7. Redirect policy

- Manual redirects only (no Node `maxRedirects` dependency).
- Each `Location` is resolved (relative allowed), then **full guard** + re-DNS.
- Max redirects: **3** (PRD §24.3).
- Loops detected via seen-set of normalized hrefs.
- Credentialed / bad-scheme / bad-port redirects rejected.
- **Redirect body hang fix:** on follow, the response stream is **destroyed immediately** (no unbounded `end` wait, body not stored).
- **POST redirects:** if `method=POST` and `followRedirects=true`, the client fails with `TARGET_POST_REDIRECT_NOT_ALLOWED` (no silent replay / method change).
- Redirect metadata (`to`) is always sanitized — never raw URL with credentials/query/fragment.

## 8. Timeout policy (hard total deadline)

| Knob                                             |               Default |
| ------------------------------------------------ | --------------------: |
| DNS                                              |                    3s |
| Connect                                          |                    5s |
| Headers                                          |                   10s |
| Body                                             |                   15s |
| Per-request hop                                  |                    5s |
| **Total wall-clock** (`TARGET_TOTAL_TIMEOUT_MS`) | **15s hard deadline** |

`RequestDeadline` is fixed at request start and is **not reset** on redirects. Every phase uses `min(configured, remainingMs)`, **including DNS resolution** on the initial target and every redirect hop. DNS is raced against the phase budget and the absolute `AbortSignal`; hanging resolvers cannot outlive the total deadline. An absolute abort timer destroys in-flight work when the total deadline elapses. Timers and abort listeners are cleaned up.

## 9. Response-size policy

- Default max **1 MiB** application bytes.
- Phase 3 compression policy **A**: request `Accept-Encoding: identity` only; non-identity `Content-Encoding` → `TARGET_CONTENT_ENCODING_NOT_ALLOWED`.
- **No decompression** is performed; limits apply to identity bodies only (honest: not post-decompression).
- Stream abort on oversize; bodies are **not** persisted by this package.

## 10. TLS policy

- `rejectUnauthorized: true` always.
- No `rejectUnauthorized: false` anywhere in this package.
- SNI = original hostname while TCP peer is pinned IP.
- Integration test: untrusted/self-signed cert rejected when openssl available.

## 11. Proxy policy

- Custom `http.Agent` with pinned `createConnection` only — **no** ProxyAgent.
- Does **not** honor `HTTP_PROXY` / `HTTPS_PROXY` for target fetches (covered by loopback integration test).
- Operators must not introduce a global proxy that bypasses pinning without re-audit.

## 11b. Request header allowlist

Caller may only set (case-insensitive): `accept`, `content-type`, `x-request-id`.

Always server-controlled: `host`, `user-agent`, `accept-encoding`.

Blocked (including case variants): `cookie`, `authorization`, `proxy-authorization`, `connection`, `transfer-encoding`, `content-length`, `expect`, `te`, `trailer`, `forwarded`, `x-forwarded-*`, `upgrade`, etc.

## 11c. Response header policy

`SafeHttpResponse.headers` is a **safe subset** (e.g. content-type, cache-control, sanitized location).  
Always dropped: `set-cookie`, auth/cookie challenge material.  
Raw Node headers are not logged or returned for persistence.

## 12. OpenAPI external-reference policy

Module: `assertOpenApiRefAllowed` / `assertOpenApiDocumentRefsSafe`.

| `$ref` form              | Policy                                      |
| ------------------------ | ------------------------------------------- |
| `#/…` same document      | Allowed                                     |
| `https://…` / `http://…` | **Denied**                                  |
| `file://…`               | **Denied**                                  |
| Relative `./…`           | **Denied** (until Phase 4 + guarded loader) |

Phase 4 parsers must call this policy before any document graph walk that could fetch.

## 13. Logging / privacy

Safe to log: request id, hostname, guard code, redirect count, byte counts, timings.

Never log: full query secrets, Authorization/Cookie, raw bodies, userinfo, database URLs.

Helpers: `sanitizeUrlForLog`, `sanitizeHeaderValue`, `buildSafeGuardLogMeta`.

## 14. Known limitations

1. **No production private-target mode** — intentional.
2. **IP literals** disabled by default; enabling is for controlled tests only and still requires public classification.
3. **OS-level alternate DNS** between pin selection and connect is mitigated by connecting to the IP we validated and checking `remoteAddress`.
4. **HTTP/2** not used for targets in Phase 3 (HTTP/1.1 via Node `http`/`https`).
5. **Deterministic audit checks** not implemented (Phase 4).
6. Coverage of exotic IP encodings depends on the WHATWG URL parser rejecting or our coercion path blocking them before request.
7. **No response decompression** in Phase 3 (identity encoding only).
8. **Transport injection is not a public API** — `createSafeHttpClient` is the only construction entry. Test-only factory lives under `src/safe-http/testing/` (excluded from production `tsc` build and package exports). No `createForTests` on any public class.
9. **TLS tests** use committed self-signed fixtures under `src/safe-http/testing/fixtures/` (deterministic; no openssl runtime dependency / no silent skip).

## 15. Test matrix

See Vitest suites under:

- `src/target-guard/target-safety-guard.test.ts`
- `src/safe-http/safe-http-client.test.ts`
- `src/safe-http/pinned-transport.integration.test.ts` (real loopback sockets)
- `src/openapi/external-ref-policy.test.ts`
- `src/logging/sanitize.test.ts`

Run:

```bash
pnpm test:security
pnpm --filter @agentlint/audit-engine test:coverage
```

Unit tests use injected DNS/transport. Low-level connector tests use local loopback servers + membership peer verify (not a production private-target bypass).

## 16. Future ownership-verified active mode

`verified_active` audit mode (PRD) may later allow additional checks **only after** ownership proof. That mode must **not** weaken SSRF defaults for unauthenticated public audits. Active mode is out of scope for Phase 3.
