import { relations } from "drizzle-orm";
import { auditTargets } from "./audit-targets.js";
import { audits } from "./audits.js";
import { auditRuns } from "./audit-runs.js";
import { findings } from "./findings.js";
import { reports } from "./reports.js";
import { paymentEvents } from "./payment-events.js";
import { aiEnrichments } from "./ai-enrichments.js";
import { ownershipChallenges } from "./ownership-challenges.js";
import { usageEvents } from "./usage-events.js";

/**
 * Explicit Drizzle relation graph (documentation + typed joins).
 * Cardinality: Audit 1 → N Payment Events (payment lifecycle history).
 */
export const auditTargetsRelations = relations(auditTargets, ({ many }) => ({
  audits: many(audits),
  ownershipChallenges: many(ownershipChallenges),
}));

export const auditsRelations = relations(audits, ({ one, many }) => ({
  target: one(auditTargets, {
    fields: [audits.targetId],
    references: [auditTargets.id],
  }),
  runs: many(auditRuns),
  findings: many(findings),
  report: one(reports),
  paymentEvents: many(paymentEvents),
  aiEnrichment: one(aiEnrichments),
  usageEvents: many(usageEvents),
}));

export const auditRunsRelations = relations(auditRuns, ({ one }) => ({
  audit: one(audits, {
    fields: [auditRuns.auditId],
    references: [audits.id],
  }),
}));

export const findingsRelations = relations(findings, ({ one }) => ({
  audit: one(audits, {
    fields: [findings.auditId],
    references: [audits.id],
  }),
}));

export const reportsRelations = relations(reports, ({ one }) => ({
  audit: one(audits, {
    fields: [reports.auditId],
    references: [audits.id],
  }),
}));

/** Audit 1 → N Payment Events (ledger / lifecycle history for Phase 7). */
export const paymentEventsRelations = relations(paymentEvents, ({ one }) => ({
  audit: one(audits, {
    fields: [paymentEvents.auditId],
    references: [audits.id],
  }),
}));

export const aiEnrichmentsRelations = relations(aiEnrichments, ({ one }) => ({
  audit: one(audits, {
    fields: [aiEnrichments.auditId],
    references: [audits.id],
  }),
}));

export const ownershipChallengesRelations = relations(ownershipChallenges, ({ one }) => ({
  target: one(auditTargets, {
    fields: [ownershipChallenges.targetId],
    references: [auditTargets.id],
  }),
}));

export const usageEventsRelations = relations(usageEvents, ({ one }) => ({
  audit: one(audits, {
    fields: [usageEvents.auditId],
    references: [audits.id],
  }),
}));
