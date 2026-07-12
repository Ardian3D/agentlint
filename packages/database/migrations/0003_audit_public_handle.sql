-- Phase 6: opaque public handle for status + unlisted share links (128-bit base64url).
-- Forward-only. Existing audits get a generated handle; uniqueness enforced.

ALTER TABLE "audits" ADD COLUMN "public_handle" text;
--> statement-breakpoint

-- Backfill existing rows with unique opaque handles (32 hex chars = 128 bits).
UPDATE "audits"
SET "public_handle" = replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
WHERE "public_handle" IS NULL;
--> statement-breakpoint

ALTER TABLE "audits" ALTER COLUMN "public_handle" SET NOT NULL;
--> statement-breakpoint

CREATE UNIQUE INDEX "audits_public_handle_uidx" ON "audits" USING btree ("public_handle");
