-- Phase 8: operational controls, target denylist, operator audit events.
-- Forward-only; non-destructive. Singleton control row uses id = 1 with CAS version.

CREATE TABLE IF NOT EXISTS "operational_controls" (
  "id" integer PRIMARY KEY DEFAULT 1,
  "accept_new_free_audits" boolean NOT NULL DEFAULT true,
  "accept_new_paid_audits" boolean NOT NULL DEFAULT true,
  "execute_queued_audits" boolean NOT NULL DEFAULT true,
  "ai_enrichment_enabled" boolean NOT NULL DEFAULT true,
  "payment_intake_enabled" boolean NOT NULL DEFAULT true,
  "maintenance_message" text,
  "version" integer NOT NULL DEFAULT 1,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_by" text NOT NULL DEFAULT 'system',
  CONSTRAINT "operational_controls_singleton_chk" CHECK ("id" = 1),
  CONSTRAINT "operational_controls_version_positive_chk" CHECK ("version" >= 1)
);

--> statement-breakpoint

INSERT INTO "operational_controls" (
  "id",
  "accept_new_free_audits",
  "accept_new_paid_audits",
  "execute_queued_audits",
  "ai_enrichment_enabled",
  "payment_intake_enabled",
  "maintenance_message",
  "version",
  "updated_by"
)
VALUES (1, true, true, true, true, true, NULL, 1, 'system')
ON CONFLICT ("id") DO NOTHING;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "target_denylist" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "rule_type" text NOT NULL,
  "normalized_value" text NOT NULL,
  "reason_code" text NOT NULL DEFAULT 'OPERATOR_BLOCK',
  "enabled" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at" timestamp with time zone,
  "created_by" text NOT NULL DEFAULT 'operator',
  CONSTRAINT "target_denylist_rule_type_chk" CHECK (
    "rule_type" IN ('exact_hostname', 'hostname_suffix', 'exact_origin')
  ),
  CONSTRAINT "target_denylist_reason_code_chk" CHECK (
    char_length("reason_code") >= 1 AND char_length("reason_code") <= 64
  )
);

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "target_denylist_rule_uidx"
  ON "target_denylist" USING btree ("rule_type", "normalized_value");

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "target_denylist_enabled_idx"
  ON "target_denylist" USING btree ("enabled")
  WHERE "enabled" = true;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "operator_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_type" text NOT NULL,
  "operator_label" text NOT NULL,
  "request_id" text,
  "object_type" text,
  "object_id_hash" text,
  "before_state" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "after_state" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "result" text NOT NULL DEFAULT 'ok',
  "error_code" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "operator_events_result_chk" CHECK (
    "result" IN ('ok', 'rejected', 'error', 'dry_run')
  )
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "operator_events_event_type_idx"
  ON "operator_events" USING btree ("event_type");

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "operator_events_created_at_idx"
  ON "operator_events" USING btree ("created_at");

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "operator_events_operator_label_idx"
  ON "operator_events" USING btree ("operator_label");
