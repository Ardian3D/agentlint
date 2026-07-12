-- Phase 5 final closure: attempt tracking + row updated_at for AI enrichments.
-- Forward-only. attempt_count increments on each successful claim (create/reclaim/force-retry).
ALTER TABLE "ai_enrichments" ADD COLUMN IF NOT EXISTS "attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_enrichments" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_enrichments" DROP CONSTRAINT IF EXISTS "ai_enrichments_attempt_count_nonneg";--> statement-breakpoint
ALTER TABLE "ai_enrichments" ADD CONSTRAINT "ai_enrichments_attempt_count_nonneg" CHECK ("attempt_count" >= 0);
