# Phase 9 Controlled Launch Checklist

**Status:** Planning template (updated Phase 9-D)  
**Do not launch until every gate is checked.**  
**Phase 9 overall is not ACCEPTED until this checklist + PRD criteria complete.**  
**Public surfaces:** no hackathon/competition/submission/judges/prizes/awards language.  
**Staging prep:** `docs/internal/PHASE_9_STAGING_PREP.md`

---

## A. Baseline

- [ ] Phase 8 ACCEPTED (`dfd0894334282e2f21109ee77000c87f270144a8` source lineage)
- [ ] Phase 9-C supply-chain **PASS**; residual R-036/R-037 understood
- [ ] Phase 9-D staging preparation complete (scripts + runbooks)
- [ ] Release candidate SHA recorded
- [ ] Working tree clean; release built from known commit
- [ ] Product owner has pushed to GitHub **manually** (if using remote CI) — agent does not push

---

## A2. GitHub push (product owner only)

- [ ] Clean working tree reviewed
- [ ] Latest commits reviewed
- [ ] Private/public repo decision made
- [ ] `git remote add origin` performed **by PO** (no URL in repo docs)
- [ ] Branch pushed **by PO**
- [ ] No `.env` / secrets in committed files
- [ ] Secret scanning / branch protection recommended settings reviewed
- [ ] CI started successfully (if configured)

---

## B. Configuration

- [ ] All required secrets in secret manager (see `docs/ENV_PRODUCTION.md`, `.env.staging.example`)
- [ ] `pnpm staging:config:check -- --env-file …` **PASS** (staging) or equivalent production check
- [ ] No secrets in `NEXT_PUBLIC_*`
- [ ] `NODE_ENV=production`
- [ ] HTTPS origins for web/API/CORS (no localhost on staging/prod)
- [ ] `TRUST_PROXY` correct for platform
- [ ] `PERSISTENCE_HASH_SECRET` strong unique (not dev placeholder)
- [ ] Operator token strong **or** operator surface intentionally disabled
- [ ] `START_WORKERS=true`; API **replica count = 1**
- [ ] AI bounds 30s / 40s / 1800 if AI enabled
- [ ] x402 disabled **or** testnet + credentials + recipient validated

---

## C. Data plane

- [ ] Postgres 16 private + TLS + backups enabled
- [ ] Redis 7-compatible private (no public unauthenticated port)
- [ ] Pre-migrate backup taken
- [ ] Migrations applied successfully **once** (not on API start)
- [ ] Connection pool within provider limits

---

## D. Deploy (order)

- [ ] Staging/production config validation PASS
- [ ] Migrate one-shot success (failure stops rollout)
- [ ] API deployed **one replica** and `/ready`
- [ ] Workers heartbeats fresh
- [ ] Web rebuilt with final API URL and healthy
- [ ] TLS certificates valid; HTTP→HTTPS
- [ ] CORS verified from web origin

---

## E. Verification

- [ ] `pnpm staging:smoke` (or production equivalent) PASS
- [ ] Smoke test log complete (`docs/internal/PHASE_9_SMOKE_TEST.md`)
- [ ] `pnpm test:public-copy` on release artifact
- [ ] Security fixture matrix green (CI or pre-release)
- [ ] SSRF denials verified
- [ ] Report hero READY/NOT READY semantics verified on fixtures
- [ ] R-033 restart/recovery plan executed on staging (before production launch)
- [ ] Rollback path reviewed (`docs/ROLLBACK.md`)

---

## F. Optional features (explicit)

- [ ] AI: product-owner approval if live DeepSeek on
- [ ] Paid path: product-owner approval if x402 on
- [ ] Mainnet: **separate** written approval (default: do not enable)
- [ ] Retention schedule: dry-run only until approved

---

## G. Observability

- [ ] Log drain configured; redaction confirmed (no secrets/prompts/raw AI)
- [ ] Uptime checks on web health, API health, readiness
- [ ] Alerts: worker heartbeat, queue backlog, audit failure, PG/Redis, payment anomaly, resource
- [ ] On-call knows kill switches (intake / execution / AI / payment)

---

## H. Compliance gates

- [ ] R-036: image IDs recorded; temporary OS-CVE acceptance still valid or rescanned after base rebuild
- [ ] R-037: PO/legal explicit resolve or accept (`ua-parser-js` AGPL path, MetaMask unknown, sharp metadata)
- [ ] Staging allowed with R-037 open; **final launch blocked** until R-037 resolved/accepted

---

## I. Freeze MVP

- [ ] Phase 11 features not started
- [ ] Phase 10 listing work not conflated with production deploy
- [ ] Known issues documented in `reports/PHASE_9_REPORT.md`

---

## J. Go / No-go

| Role                | Decision   | Date | Signature |
| ------------------- | ---------- | ---- | --------- |
| Product owner       | GO / NO-GO |      |           |
| Security / operator | GO / NO-GO |      |           |

**NO-GO** if any critical smoke item fails, secrets are exposed, R-037 unresolved for commercial launch, or Phase 9 acceptance criteria incomplete.
