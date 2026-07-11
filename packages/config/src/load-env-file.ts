import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export type LoadRootEnvFileResult = {
  loaded: boolean;
  path: string | null;
  appliedKeys: string[];
  reason?: "root_not_found" | "file_missing" | "loaded";
};

/**
 * Walk upward from startDir until pnpm-workspace.yaml is found (monorepo root).
 */
export function findMonorepoRoot(startDir: string = process.cwd()): string | null {
  let dir = resolve(startDir);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

/**
 * Minimal .env parser (KEY=VALUE). Does not execute shell expansions.
 * Supports optional single/double quotes; ignores blank lines and # comments.
 */
export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const exportPrefix = line.startsWith("export ") ? "export ".length : 0;
    const body = line.slice(exportPrefix);
    const eq = body.indexOf("=");
    if (eq <= 0) {
      continue;
    }

    const key = body.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    let value = body.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    result[key] = value;
  }

  return result;
}

/**
 * Apply parsed env values into a target process env map.
 * By default does not override keys that are already set (hosting / shell wins).
 */
export function applyEnvValues(
  values: Record<string, string>,
  target: NodeJS.ProcessEnv = process.env,
  options: { override?: boolean } = {},
): string[] {
  const applied: string[] = [];
  const override = options.override === true;

  for (const [key, value] of Object.entries(values)) {
    if (!override && target[key] !== undefined) {
      continue;
    }
    target[key] = value;
    applied.push(key);
  }

  return applied;
}

/**
 * Load repository-root `.env` for local development.
 *
 * - Never hard-codes secrets; only reads from the filesystem template/copy.
 * - Does not override existing process environment (production/hosting vars win).
 * - No-ops when monorepo root or `.env` is missing (typical production deploy).
 */
export function loadRootEnvFile(
  options: {
    startDir?: string;
    env?: NodeJS.ProcessEnv;
    override?: boolean;
    filename?: string;
  } = {},
): LoadRootEnvFileResult {
  const startDir = options.startDir ?? process.cwd();
  const target = options.env ?? process.env;
  const filename = options.filename ?? ".env";

  const root = findMonorepoRoot(startDir);
  if (!root) {
    return { loaded: false, path: null, appliedKeys: [], reason: "root_not_found" };
  }

  const envPath = join(root, filename);
  if (!existsSync(envPath)) {
    return { loaded: false, path: envPath, appliedKeys: [], reason: "file_missing" };
  }

  const parsed = parseDotEnv(readFileSync(envPath, "utf8"));
  const appliedKeys = applyEnvValues(parsed, target, { override: options.override });

  return {
    loaded: true,
    path: envPath,
    appliedKeys,
    reason: "loaded",
  };
}
