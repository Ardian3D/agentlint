export * from "./enums.js";
export * from "./audit-targets.js";
export * from "./audits.js";
export * from "./audit-runs.js";
export * from "./findings.js";
export * from "./reports.js";
export * from "./payment-events.js";
export * from "./payment-intents.js";
export * from "./ai-enrichments.js";
export * from "./ownership-challenges.js";
export * from "./usage-events.js";
export * from "./operational-controls.js";
export * from "./target-denylist.js";
export * from "./operator-events.js";
export * from "./relations.js";

import { auditTargets } from "./audit-targets.js";
import { audits } from "./audits.js";
import { auditRuns } from "./audit-runs.js";
import { findings } from "./findings.js";
import { reports } from "./reports.js";
import { paymentEvents } from "./payment-events.js";
import { paymentIntents } from "./payment-intents.js";
import { aiEnrichments } from "./ai-enrichments.js";
import { ownershipChallenges } from "./ownership-challenges.js";
import { usageEvents } from "./usage-events.js";
import { operationalControls } from "./operational-controls.js";
import { targetDenylist } from "./target-denylist.js";
import { operatorEvents } from "./operator-events.js";
import * as relations from "./relations.js";

/** Schema object for Drizzle client typing (tables + relations). */
export const schema = {
  auditTargets,
  audits,
  auditRuns,
  findings,
  reports,
  paymentEvents,
  paymentIntents,
  aiEnrichments,
  ownershipChallenges,
  usageEvents,
  operationalControls,
  targetDenylist,
  operatorEvents,
  ...relations,
};
