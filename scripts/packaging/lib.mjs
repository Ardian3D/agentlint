/**
 * Shared helpers for packaging validation (Phase 9-B).
 * Never print secret contents.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(__dirname, "../..");

export function loadForbiddenNames() {
  const path = join(__dirname, "forbidden-secret-names.json");
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, timeoutMs?: number }} [opts]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export function run(command, args, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 600_000;
  return new Promise((resolve, reject) => {
    // On Windows, avoid shell:true so Go templates like {{.Config.User}} are not
    // interpreted by PowerShell. Use shell only when explicitly requested.
    const useShell = opts.shell === true;
    const child = spawn(command, args, {
      cwd: opts.cwd ?? REPO_ROOT,
      env: { ...process.env, ...opts.env },
      shell: useShell,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Timeout after ${timeoutMs}ms: ${command} ${args.join(" ")}`));
    }, timeoutMs);
    child.stdout?.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

export function dockerAvailable() {
  return run("docker", ["version", "--format", "{{.Server.Version}}"], {
    timeoutMs: 15_000,
  })
    .then((r) => r.code === 0)
    .catch(() => false);
}

export const IMAGE_TAGS = {
  api: "agentlint-api:packaging",
  web: "agentlint-web:packaging",
  migrate: "agentlint-migrate:packaging",
};

export function assertRepoFiles() {
  const required = [
    "docker/Dockerfile.api",
    "docker/Dockerfile.web",
    "docker/Dockerfile.migrate",
    "docker/packaging/docker-compose.yml",
    "docker/packaging/.env.example",
    ".dockerignore",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
  ];
  const missing = required.filter((p) => !existsSync(join(REPO_ROOT, p)));
  if (missing.length) {
    throw new Error(`Missing packaging files: ${missing.join(", ")}`);
  }
}

/** Redact likely secrets from log snippets (never print full env). */
export function redact(text) {
  return String(text)
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "postgresql://[redacted]")
    .replace(/redis:\/\/[^\s"']+/gi, "redis://[redacted]")
    .replace(/(password|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[redacted]");
}
