CREATE TYPE "public"."ai_enrichment_status" AS ENUM('pending', 'completed', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."audit_mode" AS ENUM('passive_public', 'verified_active');--> statement-breakpoint
CREATE TYPE "public"."audit_source" AS ENUM('web', 'okx_a2mcp', 'internal');--> statement-breakpoint
CREATE TYPE "public"."audit_status" AS ENUM('pending', 'running', 'completed', 'failed', 'rejected', 'timed_out');--> statement-breakpoint
CREATE TYPE "public"."confidence" AS ENUM('high', 'medium', 'low');--> statement-breakpoint
CREATE TYPE "public"."finding_category" AS ENUM('reliability', 'api_correctness', 'security_hygiene', 'agent_usability', 'marketplace_readiness', 'payment_readiness');--> statement-breakpoint
CREATE TYPE "public"."finding_source" AS ENUM('deterministic', 'deepseek');--> statement-breakpoint
CREATE TYPE "public"."grade" AS ENUM('A', 'B', 'C', 'D', 'F');--> statement-breakpoint
CREATE TYPE "public"."ownership_challenge_method" AS ENUM('well_known_file', 'dns_txt', 'http_header', 'meta_tag');--> statement-breakpoint
CREATE TYPE "public"."ownership_challenge_status" AS ENUM('pending', 'verified', 'expired', 'failed');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'verified', 'settled', 'failed', 'not_required', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."report_visibility" AS ENUM('private', 'unlisted', 'public');--> statement-breakpoint
CREATE TYPE "public"."severity" AS ENUM('critical', 'high', 'medium', 'low', 'info');--> statement-breakpoint
CREATE TABLE "audit_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"normalized_url" text NOT NULL,
	"hostname" text NOT NULL,
	"target_hash" text NOT NULL,
	"ownership_verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_id" uuid NOT NULL,
	"source" "audit_source" NOT NULL,
	"status" "audit_status" DEFAULT 'pending' NOT NULL,
	"audit_mode" "audit_mode" DEFAULT 'passive_public' NOT NULL,
	"score_version" text,
	"engine_version" text,
	"overall_score" integer,
	"grade" "grade",
	"request_fingerprint" text NOT NULL,
	"idempotency_key_hash" text,
	"input_snapshot" jsonb NOT NULL,
	"score_breakdown" jsonb,
	"limitations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error_code" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audits_overall_score_range" CHECK ("audits"."overall_score" IS NULL OR ("audits"."overall_score" >= 0 AND "audits"."overall_score" <= 100)),
	CONSTRAINT "audits_completed_after_started" CHECK ("audits"."completed_at" IS NULL OR "audits"."started_at" IS NULL OR "audits"."completed_at" >= "audits"."started_at")
);
--> statement-breakpoint
CREATE TABLE "audit_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audit_id" uuid NOT NULL,
	"sample_index" integer NOT NULL,
	"status_code" integer,
	"content_type" text,
	"response_bytes" integer,
	"dns_ms" integer,
	"ttfb_ms" integer,
	"total_ms" integer,
	"response_shape" jsonb,
	"redirect_chain" jsonb,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_runs_audit_id_sample_index_uidx" UNIQUE("audit_id","sample_index"),
	CONSTRAINT "audit_runs_sample_index_nonneg" CHECK ("audit_runs"."sample_index" >= 0),
	CONSTRAINT "audit_runs_response_bytes_nonneg" CHECK ("audit_runs"."response_bytes" IS NULL OR "audit_runs"."response_bytes" >= 0),
	CONSTRAINT "audit_runs_dns_ms_nonneg" CHECK ("audit_runs"."dns_ms" IS NULL OR "audit_runs"."dns_ms" >= 0),
	CONSTRAINT "audit_runs_ttfb_ms_nonneg" CHECK ("audit_runs"."ttfb_ms" IS NULL OR "audit_runs"."ttfb_ms" >= 0),
	CONSTRAINT "audit_runs_total_ms_nonneg" CHECK ("audit_runs"."total_ms" IS NULL OR "audit_runs"."total_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audit_id" uuid NOT NULL,
	"finding_key" text NOT NULL,
	"check_id" text NOT NULL,
	"severity" "severity" NOT NULL,
	"category" "finding_category" NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"remediation" text NOT NULL,
	"penalty" integer DEFAULT 0 NOT NULL,
	"confidence" "confidence" NOT NULL,
	"source" "finding_source" NOT NULL,
	"references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "findings_audit_id_finding_key_uidx" UNIQUE("audit_id","finding_key"),
	CONSTRAINT "findings_penalty_nonneg" CHECK ("findings"."penalty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audit_id" uuid NOT NULL,
	"public_slug" text NOT NULL,
	"visibility" "report_visibility" DEFAULT 'unlisted' NOT NULL,
	"badge_token_hash" text,
	"report_json" jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audit_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"network" text NOT NULL,
	"asset" text NOT NULL,
	"amount" numeric(36, 18) NOT NULL,
	"recipient" text NOT NULL,
	"payment_reference_hash" text,
	"settlement_tx_hash" text,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"verified_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_enrichments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audit_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"status" "ai_enrichment_status" DEFAULT 'pending' NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"estimated_cost_usd" numeric(12, 8),
	"validated_output" jsonb,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_enrichments_input_tokens_nonneg" CHECK ("ai_enrichments"."input_tokens" IS NULL OR "ai_enrichments"."input_tokens" >= 0),
	CONSTRAINT "ai_enrichments_output_tokens_nonneg" CHECK ("ai_enrichments"."output_tokens" IS NULL OR "ai_enrichments"."output_tokens" >= 0),
	CONSTRAINT "ai_enrichments_cost_nonneg" CHECK ("ai_enrichments"."estimated_cost_usd" IS NULL OR "ai_enrichments"."estimated_cost_usd"::numeric >= 0)
);
--> statement-breakpoint
CREATE TABLE "ownership_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_id" uuid NOT NULL,
	"method" "ownership_challenge_method" NOT NULL,
	"token_hash" text NOT NULL,
	"status" "ownership_challenge_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audit_id" uuid,
	"event_name" text NOT NULL,
	"properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audits" ADD CONSTRAINT "audits_target_id_audit_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."audit_targets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_runs" ADD CONSTRAINT "audit_runs_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_enrichments" ADD CONSTRAINT "ai_enrichments_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_challenges" ADD CONSTRAINT "ownership_challenges_target_id_audit_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."audit_targets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_events" ADD CONSTRAINT "usage_events_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "audit_targets_target_hash_uidx" ON "audit_targets" USING btree ("target_hash");--> statement-breakpoint
CREATE INDEX "audit_targets_hostname_idx" ON "audit_targets" USING btree ("hostname");--> statement-breakpoint
CREATE INDEX "audits_target_id_idx" ON "audits" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "audits_status_idx" ON "audits" USING btree ("status");--> statement-breakpoint
CREATE INDEX "audits_created_at_idx" ON "audits" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audits_request_fingerprint_idx" ON "audits" USING btree ("request_fingerprint");--> statement-breakpoint
CREATE INDEX "audits_idempotency_key_hash_idx" ON "audits" USING btree ("idempotency_key_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "audits_idempotency_key_hash_uidx" ON "audits" USING btree ("idempotency_key_hash") WHERE "audits"."idempotency_key_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "audit_runs_audit_id_idx" ON "audit_runs" USING btree ("audit_id");--> statement-breakpoint
CREATE INDEX "findings_audit_id_idx" ON "findings" USING btree ("audit_id");--> statement-breakpoint
CREATE INDEX "findings_severity_idx" ON "findings" USING btree ("severity");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_audit_id_uidx" ON "reports" USING btree ("audit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_public_slug_uidx" ON "reports" USING btree ("public_slug");--> statement-breakpoint
CREATE INDEX "reports_visibility_idx" ON "reports" USING btree ("visibility");--> statement-breakpoint
CREATE INDEX "payment_events_audit_id_idx" ON "payment_events" USING btree ("audit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_events_payment_reference_hash_uidx" ON "payment_events" USING btree ("payment_reference_hash") WHERE "payment_events"."payment_reference_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payment_events_settlement_tx_hash_idx" ON "payment_events" USING btree ("settlement_tx_hash");--> statement-breakpoint
CREATE INDEX "payment_events_status_idx" ON "payment_events" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_enrichments_audit_id_uidx" ON "ai_enrichments" USING btree ("audit_id");--> statement-breakpoint
CREATE INDEX "ai_enrichments_status_idx" ON "ai_enrichments" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ownership_challenges_target_id_idx" ON "ownership_challenges" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "ownership_challenges_expires_at_idx" ON "ownership_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ownership_challenges_token_hash_idx" ON "ownership_challenges" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "usage_events_event_name_idx" ON "usage_events" USING btree ("event_name");--> statement-breakpoint
CREATE INDEX "usage_events_audit_id_idx" ON "usage_events" USING btree ("audit_id");--> statement-breakpoint
CREATE INDEX "usage_events_created_at_idx" ON "usage_events" USING btree ("created_at");