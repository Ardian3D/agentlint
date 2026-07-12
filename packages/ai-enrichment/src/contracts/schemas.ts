import { z } from "zod";
import { gradeSchema } from "@agentlint/shared";
import { AI_LIMITS } from "./limits.js";

export const aiEnrichmentInputFindingSchema = z
  .object({
    findingKey: z.string().min(1).max(128),
    checkId: z.string().min(1).max(128),
    category: z.string().min(1).max(64),
    severity: z.string().min(1).max(32),
    title: z.string().min(1).max(AI_LIMITS.maxTitleLength),
    summary: z.string().min(1).max(AI_LIMITS.maxSummaryLength),
    remediation: z.string().min(1).max(AI_LIMITS.maxRemediationLength),
    confidence: z.string().min(1).max(32),
    evidenceTypes: z
      .array(z.string().min(1).max(AI_LIMITS.maxEvidenceTypeLength))
      .max(AI_LIMITS.maxEvidenceTypes),
  })
  .strict();

export const aiEnrichmentInputSchema = z
  .object({
    schemaVersion: z.literal(AI_LIMITS.schemaInputVersion),
    auditId: z.string().uuid(),
    engineVersion: z.string().min(1).max(64),
    scoreVersion: z.string().min(1).max(64),
    overallScore: z.number().int().min(0).max(100),
    grade: gradeSchema,
    scoreBreakdown: z
      .object({
        reliability: z.number().min(0).max(100),
        apiCorrectness: z.number().min(0).max(100),
        securityHygiene: z.number().min(0).max(100),
        agentUsability: z.number().min(0).max(100),
        marketplaceReadiness: z.number().min(0).max(100),
      })
      .strict(),
    findings: z.array(aiEnrichmentInputFindingSchema).max(AI_LIMITS.maxFindings),
    limitations: z
      .array(z.string().min(1).max(AI_LIMITS.maxLimitationLength))
      .max(AI_LIMITS.maxLimitations),
  })
  .strict();

export type AiEnrichmentInput = z.infer<typeof aiEnrichmentInputSchema>;
export type AiEnrichmentInputFinding = z.infer<typeof aiEnrichmentInputFindingSchema>;

/** Re-export shared validated output as package contract. */
export {
  aiValidatedOutputSchema as aiEnrichmentOutputSchema,
  type AiValidatedOutput as AiEnrichmentOutput,
} from "@agentlint/shared";
