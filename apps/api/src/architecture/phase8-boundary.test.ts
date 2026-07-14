import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const apiRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const monorepoRoot = join(apiRoot, "../../..");

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTsFiles(full, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

describe("Phase 8 architecture boundaries", () => {
  it("internal operations routes exist and require operator auth module", () => {
    const internal = readFileSync(join(apiRoot, "routes/internal-operations.ts"), "utf8");
    expect(internal).toMatch(/authenticateOperator/);
    expect(internal).toMatch(/createInternalOperationsRouter/);
    expect(internal).toMatch(/\/status/);
    expect(internal).toMatch(/\/controls/);
    expect(internal).toMatch(/no-store/);
    expect(internal).toMatch(/noindex/);
    // Must not log Authorization
    expect(internal).not.toMatch(/logger\.(info|warn|error).*authorization/i);
  });

  it("app mounts internal ops under /internal/v1/operations only", () => {
    const app = readFileSync(join(apiRoot, "app.ts"), "utf8");
    expect(app).toMatch(/\/internal\/v1\/operations/);
    expect(app).toMatch(/createInternalOperationsRouter/);
    expect(app).not.toMatch(/app\.use\("\/admin/);
    expect(app).not.toMatch(/app\.use\("\/metrics/);
  });

  it("web package has no OPERATOR_TOKEN or internal ops client", () => {
    const webRoot = join(monorepoRoot, "apps/web");
    const files = walkTsFiles(webRoot).filter(
      (f) => !f.includes("node_modules") && !f.includes(".next"),
    );
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/OPERATOR_TOKEN/);
      expect(text).not.toMatch(/\/internal\/v1\/operations/);
    }
  });

  it("payment reconciliation is not gated by intake pause in payment worker wiring", () => {
    const app = readFileSync(join(apiRoot, "app.ts"), "utf8");
    // Payment worker starts independently of acceptNewPaidAudits
    expect(app).toMatch(/paymentWorker\.start/);
    expect(app).toMatch(/Intake kill switch does NOT stop reconciliation/);
  });

  it("execution pause path does not mark audits failed for pause", () => {
    const queue = readFileSync(join(apiRoot, "services/audit-job-queue.ts"), "utf8");
    expect(queue).toMatch(/execution_paused_requeue/);
    expect(queue).toMatch(/isExecutionEnabled/);
  });
});
