/**
 * Operator CLI: fetch protected economics / cost-per-audit (requires OPERATOR_TOKEN).
 * Never prints the token. Labels testnet amounts as non-monetary.
 */

const base = (process.env.API_BASE_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const token = process.env.OPERATOR_TOKEN;

function redact(s: string): string {
  return s
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/postgresql:\/\/[^\s"]+/gi, "postgresql://[redacted]")
    .replace(/0x[a-fA-F0-9]{40}/g, "0x[redacted]");
}

async function main(): Promise<void> {
  if (!token || token.length < 43) {
    console.error(
      JSON.stringify({
        ok: false,
        error: "OPERATOR_TOKEN not configured (need strong server token; never pass via argv)",
      }),
    );
    process.exit(1);
  }
  const [econ, costs] = await Promise.all([
    fetch(`${base}/internal/v1/operations/economics`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    }),
    fetch(`${base}/internal/v1/operations/audit-costs?limit=20`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    }),
  ]);
  const econText = await econ.text();
  const costsText = await costs.text();
  if (!econ.ok || !costs.ok) {
    console.error(
      redact(
        JSON.stringify({
          ok: false,
          economicsStatus: econ.status,
          auditCostsStatus: costs.status,
        }),
      ),
    );
    process.exit(1);
  }
  console.log(
    redact(
      JSON.stringify({
        ok: true,
        note: "TESTNET payment amounts are not fiat revenue",
        economics: JSON.parse(econText),
        auditCosts: JSON.parse(costsText),
      }),
    ),
  );
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: e instanceof Error ? e.name : "error" }));
  process.exit(1);
});
