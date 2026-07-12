-- Phase 5 final closure: claim lease for cross-process AI enrichment concurrency.
-- Forward-only. pending rows use claimed_at + lease_expires_at for stale recovery.
ALTER TABLE "ai_enrichments" ADD COLUMN IF NOT EXISTS "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_enrichments" ADD COLUMN IF NOT EXISTS "lease_expires_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_enrichments_lease_expires_at_idx" ON "ai_enrichments" USING btree ("lease_expires_at");
