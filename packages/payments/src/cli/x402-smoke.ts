/**
 * Optional live testnet smoke — NEVER runs under automated tests.
 * Requires X402_ENABLED=true and X402_SMOKE_CONFIRM=YES.
 */
function main(): void {
  if (process.env.X402_SMOKE_CONFIRM !== "YES") {
    console.error(
      "Refusing smoke: set X402_SMOKE_CONFIRM=YES and X402_ENABLED=true for testnet-only manual smoke.",
    );
    process.exit(2);
  }
  if (process.env.X402_ENABLED !== "true" && process.env.X402_ENABLED !== "1") {
    console.error("Refusing smoke: X402_ENABLED must be true.");
    process.exit(2);
  }
  console.warn(
    "x402:smoke is a manual testnet tool. It may prompt a wallet signature and use testnet gas.",
  );
  console.warn("Automated Phase 7 acceptance does not require this command.");
  console.error(
    "Live smoke is not auto-executed in this environment (no funded wallet / no claim of success).",
  );
  process.exit(3);
}

main();
