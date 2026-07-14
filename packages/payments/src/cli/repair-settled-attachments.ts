/**
 * Bounded local repair for settled payment intents with partial audit linkage
 * or stale PAYMENT_SETTLEMENT_PENDING safe_error_code.
 *
 * Safe output only: counts + short prefixes. Never prints full handles, tx hashes,
 * or payment payloads. Never alters non-settled rows. Never re-settles.
 *
 * Usage (from monorepo root, with DATABASE_URL):
 *   pnpm --filter @agentlint/payments exec tsx src/cli/repair-settled-attachments.ts
 */

import {
  createDatabaseClient,
  PaymentIntentRepository,
  AuditRepository,
} from "@agentlint/database";

const LIMIT = 200;

function prefix(value: string | null | undefined, n = 8): string {
  if (!value) return "(none)";
  return `${value.slice(0, n)}…`;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const hashSecret = process.env.PERSISTENCE_HASH_SECRET ?? "dev-only-not-for-prod";
  const db = createDatabaseClient(url);
  const intents = new PaymentIntentRepository(db.db);
  const audits = new AuditRepository(db.db, hashSecret);

  let examined = 0;
  let clearedStaleError = 0;
  let attachedAuditId = 0;
  let skipped = 0;
  let errors = 0;

  try {
    const rows = await intents.listSettledNeedingRepair({ limit: LIMIT });
    examined = rows.length;

    for (const row of rows) {
      try {
        if (row.status !== "settled") {
          skipped += 1;
          continue;
        }

        let auditId = row.auditId;
        let didAttach = false;

        // Attach missing audit_id when public_handle resolves to an audit.
        if (row.publicHandle && !row.auditId) {
          const audit = await audits.findByPublicHandle(row.publicHandle);
          if (audit) {
            const updated = await intents.casUpdateStatus({
              id: row.id,
              fromStatus: "settled",
              toStatus: "settled",
              auditId: audit.id,
              publicHandle: row.publicHandle,
              safeErrorCode: null,
            });
            if (updated?.auditId) {
              auditId = updated.auditId;
              didAttach = true;
              attachedAuditId += 1;
            }
          } else {
            skipped += 1;
            console.log(
              `skip attach req=${prefix(row.requirementId, 12)} handle=${prefix(row.publicHandle)} (no audit)`,
            );
            continue;
          }
        }

        // Clear stale transient error on settled success.
        if (row.safeErrorCode === "PAYMENT_SETTLEMENT_PENDING") {
          if (!didAttach) {
            const updated = await intents.casUpdateStatus({
              id: row.id,
              fromStatus: "settled",
              toStatus: "settled",
              auditId: auditId ?? undefined,
              publicHandle: row.publicHandle ?? undefined,
              safeErrorCode: null,
            });
            if (updated && updated.safeErrorCode == null) {
              clearedStaleError += 1;
            } else {
              skipped += 1;
            }
          } else {
            // attach path already cleared error
            clearedStaleError += 1;
          }
        } else if (!didAttach) {
          skipped += 1;
        }

        console.log(
          `ok req=${prefix(row.requirementId, 12)} handle=${prefix(row.publicHandle)} audit=${auditId ? "set" : "null"}`,
        );
      } catch {
        errors += 1;
      }
    }
  } finally {
    await db.close();
  }

  console.log("--- repair summary (safe) ---");
  console.log(`examined=${examined}`);
  console.log(`attached_audit_id=${attachedAuditId}`);
  console.log(`cleared_stale_pending_error=${clearedStaleError}`);
  console.log(`skipped=${skipped}`);
  console.log(`errors=${errors}`);
  console.log(`limit=${LIMIT}`);
}

main().catch((err) => {
  console.error("repair failed:", err instanceof Error ? err.message.slice(0, 200) : "unknown");
  process.exit(1);
});
