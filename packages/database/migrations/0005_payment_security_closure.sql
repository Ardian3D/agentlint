-- Phase 7 payment security closure: unique idempotency, fencing claims, recovery fields.
-- Forward-only; non-destructive.
--
-- DB-level invariants (enforced here or in 0004):
--   * unique requirement_id
--   * unique authorization_fingerprint (when set)
--   * unique settlement_tx_hash (when set)
--   * unique idempotency_key_hash (when set) — one intent per paid-op key
--   * amount_base_units digit-string CHECK
--   * audit_id FK → audits (restrict delete)
-- App-level (not DB CHECK — status set evolves with workers / manual_review):
--   * full status transition graph (state-machine.ts)
--   * public_handle ↔ audit relationship consistency after attach
--   * request fingerprint match on paid retries

ALTER TABLE "payment_intents"
  ADD COLUMN IF NOT EXISTS "owner_token" text,
  ADD COLUMN IF NOT EXISTS "owner_phase" text,
  ADD COLUMN IF NOT EXISTS "owner_expires_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "reconcile_attempts" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "last_reconcile_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "request_snapshot" text;

--> statement-breakpoint

-- One paid operation per idempotency binding (hash of raw Idempotency-Key).
CREATE UNIQUE INDEX IF NOT EXISTS "payment_intents_idempotency_uidx"
  ON "payment_intents" USING btree ("idempotency_key_hash")
  WHERE "payment_intents"."idempotency_key_hash" IS NOT NULL;

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "payment_intents_pending_reconcile_idx"
  ON "payment_intents" USING btree ("status", "updated_at")
  WHERE "status" = 'settlement_pending';

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "payment_intents_settled_orphan_idx"
  ON "payment_intents" USING btree ("status", "updated_at")
  WHERE "status" = 'settled' AND "public_handle" IS NULL;

--> statement-breakpoint

-- Integer base-unit amounts only (no floats / scientific notation).
DO $$ BEGIN
  ALTER TABLE "payment_intents"
    ADD CONSTRAINT "payment_intents_amount_digits_chk"
    CHECK ("amount_base_units" ~ '^[0-9]+$');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

--> statement-breakpoint

-- Safe status allow-list (includes manual_review from reconciliation).
DO $$ BEGIN
  ALTER TABLE "payment_intents"
    ADD CONSTRAINT "payment_intents_status_chk"
    CHECK ("status" IN (
      'required',
      'verification_pending',
      'verified',
      'settlement_pending',
      'settled',
      'failed',
      'expired',
      'manual_review'
    ));
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
