/**
 * Safety guards for integration tests against real PostgreSQL.
 * Never truncate or migrate production databases from test code.
 */

const PRODUCTION_HOST_MARKERS = [
  "neon.tech",
  "supabase.co",
  "rds.amazonaws.com",
  "azure.com",
  "cloudsql",
  "digitalocean.com",
  "render.com",
  "railway.app",
  "prod",
];

export type TestDatabaseGuardResult =
  { ok: true; databaseName: string; host: string } | { ok: false; reason: string };

export function parseDatabaseUrl(url: string): {
  host: string;
  databaseName: string;
  hrefSafe: string;
} {
  const parsed = new URL(url);
  const databaseName = parsed.pathname.replace(/^\//, "").split("?")[0] ?? "";
  return {
    host: parsed.hostname.toLowerCase(),
    databaseName,
    // Never return password
    hrefSafe: `${parsed.protocol}//${parsed.hostname}:${parsed.port || "5432"}/${databaseName}`,
  };
}

/**
 * Accepts only local/test databases whose name looks like a test DB.
 * Recommended local name: agentlint_test
 */
export function assertSafeTestDatabaseUrl(
  url: string,
  options: {
    nodeEnv?: string;
    productionDatabaseUrl?: string | null;
    requireTestNameMarker?: boolean;
  } = {},
): TestDatabaseGuardResult {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? "test";
  if (nodeEnv !== "test" && nodeEnv !== "development") {
    return { ok: false, reason: `NODE_ENV=${nodeEnv} is not allowed for destructive test setup` };
  }

  let host: string;
  let databaseName: string;
  try {
    const parsed = parseDatabaseUrl(url);
    host = parsed.host;
    databaseName = parsed.databaseName;
  } catch {
    return { ok: false, reason: "Invalid database URL" };
  }

  if (!databaseName) {
    return { ok: false, reason: "Database name missing from URL" };
  }

  const requireMarker = options.requireTestNameMarker !== false;
  const looksLikeTest =
    databaseName === "agentlint_test" ||
    databaseName.endsWith("_test") ||
    databaseName.includes("test");

  if (requireMarker && !looksLikeTest) {
    return {
      ok: false,
      reason: `Database name "${databaseName}" is not a recognized test database (expected agentlint_test or *_test)`,
    };
  }

  if (PRODUCTION_HOST_MARKERS.some((marker) => host.includes(marker))) {
    return { ok: false, reason: `Host "${host}" looks like production and is blocked for tests` };
  }

  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "postgres", "db"]);
  if (!localHosts.has(host) && !host.endsWith(".local")) {
    // Allow CI service hostnames that are not production markers
    if (host !== "postgres" && !host.includes("github") && host !== "localhost") {
      // Still block unknown remote hosts when name is test — prefer explicit local only
      if (!["localhost", "127.0.0.1", "postgres"].includes(host)) {
        // For CI, host is often "localhost" for service containers — already covered.
        // Unknown remote hosts with test DB name: still refuse by default.
        return {
          ok: false,
          reason: `Host "${host}" is not in the local/CI allowlist for test databases`,
        };
      }
    }
  }

  if (options.productionDatabaseUrl) {
    try {
      const prod = parseDatabaseUrl(options.productionDatabaseUrl);
      if (prod.host === host && prod.databaseName === databaseName) {
        return { ok: false, reason: "TEST database URL matches production DATABASE_URL" };
      }
      // Same host but different DB name is OK (local docker)
    } catch {
      // ignore invalid production URL comparison
    }
  }

  return { ok: true, databaseName, host };
}

export function requireSafeTestDatabaseUrl(url: string | undefined | null): string {
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is required for integration tests (recommended: postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_test)",
    );
  }
  const result = assertSafeTestDatabaseUrl(url, {
    nodeEnv: process.env.NODE_ENV ?? "test",
    productionDatabaseUrl: process.env.DATABASE_URL,
  });
  if (!result.ok) {
    throw new Error(`Refusing to run tests: ${result.reason}`);
  }
  return url;
}
