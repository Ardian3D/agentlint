# Phase 9 Production / Staging Smoke Test Checklist

**Mode:** No-payment, no wallet signature, no unapproved live DeepSeek  
**Status:** Planning template — fill results at deploy time  
**Related:** `docs/DEPLOYMENT.md`, `docs/internal/PHASE_9_STAGING_PREP.md`  
**Automated (staging):**

```bash
pnpm staging:smoke -- \
  --web-url https://staging.agentlint.example \
  --api-url https://api-staging.agentlint.example
```

Args-only offline check: add `--dry-run-args`. Infra-only: add `--skip-audit`.

---

## Environment under test

| Field         | Value                              |
| ------------- | ---------------------------------- |
| Date (UTC)    |                                    |
| Operator      |                                    |
| Web URL       |                                    |
| API URL       |                                    |
| Git SHA       |                                    |
| AI enabled?   |                                    |
| x402 enabled? |                                    |
| Config check  | `pnpm staging:config:check` ☐ PASS |

---

## 1. Infrastructure

| #   | Check              | Command / route              | Expect                 | Result | Notes              |
| --- | ------------------ | ---------------------------- | ---------------------- | ------ | ------------------ |
| 1   | Web health         | `GET {WEB}/api/health`       | 200 ok                 | ☐      |                    |
| 2   | API health         | `GET {API}/health`           | 200 ok                 | ☐      |                    |
| 3   | API ready          | `GET {API}/ready`            | ready; pg/redis ok     | ☐      | No secrets in body |
| 4   | Postgres via ready | ready.checks.postgres.ok     | true                   | ☐      |                    |
| 5   | Redis via ready    | ready.checks.redis.ok        | true                   | ☐      |                    |
| 6   | Worker heartbeat   | private status or Redis keys | fresh audit_queue beat | ☐      | Operator only      |

---

## 2. Public free path (fixture-safe)

| #   | Check                                                                  | Expect                               | Result | Notes          |
| --- | ---------------------------------------------------------------------- | ------------------------------------ | ------ | -------------- |
| 7   | Free create against **public fixture/consent target** or reject unsafe | 202/200 or safe error                | ☐      | No private IPs |
| 8   | Status poll restores handle                                            | terminal or processing               | ☐      |                |
| 9   | Report GET when completed                                              | 200 public DTO                       | ☐      |                |
| 10  | READY semantics (200 fixture if available)                             | verdict ready-like                   | ☐      |                |
| 11  | NOT READY semantics (404/5xx fixture if available)                     | NOT READY primary; hygiene secondary | ☐      |                |
| 12  | Report page share/meta                                                 | no Grade A readiness misclaim        | ☐      |                |

---

## 3. AI (fixture / mock only unless approved)

| #   | Check                                    | Expect                            | Result | Notes                    |
| --- | ---------------------------------------- | --------------------------------- | ------ | ------------------------ |
| 13  | Pending AI UI (visual-review or fixture) | loader; report visible            | ☐      |                          |
| 14  | Client poll target                       | GET report only                   | ☐      | No DeepSeek from browser |
| 15  | Completed AI (if already present)        | advisory section; score unchanged | ☐      |                          |

**Live DeepSeek:** separate explicit approval — not part of default smoke.

---

## 4. Security denials

| #   | Check                                      | Expect                                                    | Result | Notes                                                      |
| --- | ------------------------------------------ | --------------------------------------------------------- | ------ | ---------------------------------------------------------- |
| 16  | Operator no auth                           | `GET /internal/v1/operations/status` → **404**            | ☐      |                                                            |
| 17  | Operator wrong token                       | **404**                                                   | ☐      | Do not log token                                           |
| 18  | SSRF localhost                             | `POST /api/v1/audits` `http://127.0.0.1/` → 4xx safe code | ☐      |                                                            |
| 19  | SSRF metadata IP                           | blocked                                                   | ☐      | Do not hit real cloud metadata from prod if policy forbids |
| 20  | Public `/admin` `/metrics`                 | 404                                                       | ☐      |                                                            |
| 21  | Public-copy scan on release tree           | `pnpm test:public-copy` PASS                              | ☐      |                                                            |
| 22  | No secrets in browser bundle / report HTML | no OPERATOR_TOKEN / API keys / sk- shapes                 | ☐      |                                                            |

---

## 5. Abuse / limits (lightweight)

| #   | Check                       | Expect  | Result | Notes                  |
| --- | --------------------------- | ------- | ------ | ---------------------- |
| 23  | Body oversize               | 413/400 | ☐      | Optional               |
| 24  | CORS from disallowed origin | blocked | ☐      | Browser or curl Origin |

---

## 6. Staging extras (Phase 9-D)

| #   | Check                          | Expect                                    | Result | Notes |
| --- | ------------------------------ | ----------------------------------------- | ------ | ----- |
| 25  | HTTP → HTTPS redirect          | 3xx to https or platform TLS-only         | ☐      |       |
| 26  | Report/share URLs staging host | `REPORT_PUBLIC_BASE_URL` uses staging web | ☐      |       |
| 27  | CORS allowlist                 | evil origin not reflected                 | ☐      |       |
| 28  | CSP connect-src                | allows staging API host                   | ☐      |       |
| 29  | Config validation              | `staging:config:check` PASS               | ☐      |       |

## 7. R-033 restart (separate controlled window)

See `docs/internal/PHASE_9_STAGING_PREP.md` §9. Do **not** run until staging exists. Not part of default smoke.

## 8. Explicitly out of scope (separate approval)

- [ ] Live wallet signature
- [ ] Live payment settlement
- [ ] Live DeepSeek provider call
- [ ] Retention apply on production/staging data
- [ ] Mainnet x402
- [ ] Actual cloud provisioning from this checklist

---

## Sign-off

| Role          | Name | Date | Result          |
| ------------- | ---- | ---- | --------------- |
| Deployer      |      |      | ☐ PASS / ☐ FAIL |
| Product owner |      |      | ☐ PASS / ☐ FAIL |

**Failed checks block launch.** Record request IDs only — never paste secrets.
