CREATE TABLE IF NOT EXISTS "payment_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requirement_id" text NOT NULL,
	"requirement_hash" text NOT NULL,
	"operation_type" text NOT NULL,
	"resource" text NOT NULL,
	"protocol_version" integer DEFAULT 2 NOT NULL,
	"scheme" text DEFAULT 'exact' NOT NULL,
	"network" text NOT NULL,
	"chain_id" integer NOT NULL,
	"asset_address" text NOT NULL,
	"asset_symbol" text NOT NULL,
	"asset_decimals" integer NOT NULL,
	"amount_base_units" text NOT NULL,
	"recipient" text NOT NULL,
	"status" text DEFAULT 'required' NOT NULL,
	"authorization_fingerprint" text,
	"settlement_tx_hash" text,
	"idempotency_key_hash" text,
	"request_fingerprint" text,
	"audit_id" uuid,
	"public_handle" text,
	"safe_error_code" text,
	"price_version" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"verified_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_intents_requirement_id_uidx" ON "payment_intents" USING btree ("requirement_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_intents_auth_fp_uidx" ON "payment_intents" USING btree ("authorization_fingerprint") WHERE "payment_intents"."authorization_fingerprint" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_intents_settlement_tx_uidx" ON "payment_intents" USING btree ("settlement_tx_hash") WHERE "payment_intents"."settlement_tx_hash" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_intents_status_idx" ON "payment_intents" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_intents_idempotency_idx" ON "payment_intents" USING btree ("idempotency_key_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_intents_audit_id_idx" ON "payment_intents" USING btree ("audit_id");
