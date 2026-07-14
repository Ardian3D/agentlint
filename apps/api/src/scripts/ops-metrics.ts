/**
 * Operator CLI: fetch protected metrics (requires OPERATOR_TOKEN + API_BASE_URL).
 * Never prints the token. Redacts sensitive patterns from output.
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
  const res = await fetch(`${base}/internal/v1/operations/metrics`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(redact(JSON.stringify({ ok: false, status: res.status })));
    process.exit(1);
  }
  console.log(redact(text));
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: e instanceof Error ? e.name : "error" }));
  process.exit(1);
});
