# Phase 9 Controlled Launch Checklist

**Status:** Planning template  
**Do not launch until every gate is checked.**  
**Public surfaces:** no hackathon/competition/submission/judges/prizes/awards language.

---

## A. Baseline

- [ ] Phase 8 ACCEPTED (`dfd0894334282e2f21109ee77000c87f270144a8` source lineage)
- [ ] Release candidate SHA recorded
- [ ] Working tree clean; release built from known commit
- [ ] No git remote push required for local-only launch; production deploy uses approved channel

---

## B. Configuration

- [ ] All required secrets in secret manager (see `docs/ENV_PRODUCTION.md`)
- [ ] No secrets in `NEXT_PUBLIC_*`
- [ ] `NODE_ENV=production`
- [ ] HTTPS origins for web/API/CORS
- [ ] `TRUST_PROXY` correct for platform
- [ ] `PERSISTENCE_HASH_SECRET` strong unique (not dev placeholder)
- [ ] Operator token strong **or** operator surface intentionally disabled
- [ ] AI bounds 30s / 40s / 1800 if AI enabled
- [ ] x402 disabled **or** testnet + credentials + recipient validated

---

## C. Data plane

- [ ] Postgres private + backups enabled
- [ ] Redis private
- [ ] Pre-migrate backup taken
- [ ] Migrations applied successfully
- [ ] Connection pool within provider limits

---

## D. Deploy

- [ ] API deployed and `/ready`
- [ ] Workers heartbeats fresh
- [ ] Web deployed and healthy
- [ ] TLS certificates valid
- [ ] CORS verified from production web origin

---

## E. Verification

- [ ] Smoke test log complete (`docs/internal/PHASE_9_SMOKE_TEST.md`)
- [ ] `pnpm test:public-copy` on release artifact
- [ ] Security fixture matrix green (CI or pre-release)
- [ ] SSRF denials verified
- [ ] Report hero READY/NOT READY semantics verified on fixtures
- [ ] Rollback path reviewed (`docs/ROLLBACK.md`)

---

## F. Optional features (explicit)

- [ ] AI: product-owner approval if live DeepSeek on
- [ ] Paid path: product-owner approval if x402 on
- [ ] Mainnet: **separate** written approval (default: do not enable)
- [ ] Retention schedule: dry-run only until approved

---

## G. Observability

- [ ] Log drain configured; redaction confirmed
- [ ] Uptime checks on `/health` and web
- [ ] Alert path defined (operator evaluate / log shipping)
- [ ] On-call knows kill switches (intake / execution / AI / payment)

---

## H. Freeze MVP

- [ ] Phase 11 features not started
- [ ] Phase 10 listing work not conflated with production deploy
- [ ] Known issues documented in `reports/PHASE_9_REPORT.md`

---

## I. Go / No-go

| Role                | Decision   | Date | Signature |
| ------------------- | ---------- | ---- | --------- |
| Product owner       | GO / NO-GO |      |           |
| Security / operator | GO / NO-GO |      |           |

**NO-GO** if any critical smoke item fails or secrets are exposed.
