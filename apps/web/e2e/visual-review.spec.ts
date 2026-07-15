import { expect, test } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";

/**
 * Generates Phase 6 visual review screenshots under artifacts/phase6-visual-review-v3/.
 * Not a strict visual regression suite — captures local review artifacts only.
 */
const OUT = path.resolve(process.cwd(), "../../artifacts/phase6-visual-review-v3");

test.describe("phase 6 visual review screenshots", () => {
  test.beforeAll(() => {
    fs.mkdirSync(OUT, { recursive: true });
  });

  test("landing desktop 1440", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.screenshot({
      path: path.join(OUT, "landing-desktop-1440.png"),
      fullPage: true,
    });
  });

  test("landing mobile 390", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.screenshot({
      path: path.join(OUT, "landing-mobile-390.png"),
      fullPage: true,
    });
  });

  test("audit form desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/audit");
    await expect(page.getByLabel(/Public agent or API URL/i)).toBeVisible();
    await page.screenshot({
      path: path.join(OUT, "audit-form-desktop.png"),
      fullPage: true,
    });
  });

  test("processing page", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/visual-review/processing");
    await expect(page.getByRole("heading", { name: /Running your audit/i })).toBeVisible();
    await page.screenshot({
      path: path.join(OUT, "processing-page.png"),
      fullPage: true,
    });
  });

  test("completed report", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/visual-review/completed-report");
    await expect(page.getByText(/Grade B/i).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /AI advisory/i })).toBeVisible();
    await expect(page.getByText(/Does not affect score/i)).toBeVisible();
    await page.screenshot({
      path: path.join(OUT, "completed-report.png"),
      fullPage: true,
    });
  });

  test("AI failed report state", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/visual-review/ai-failed");
    await expect(page.getByText(/Grade B/i).first()).toBeVisible();
    await expect(page.getByText(/Does not affect score/i)).toBeVisible();
    await expect(page.getByText(/could not be generated/i)).toBeVisible();
    await expect(page.getByText(/deterministic audit remains complete/i)).toBeVisible();
    // No nested duplicate “unavailable” card stack.
    await expect(page.getByText(/AI guidance unavailable/i)).toHaveCount(0);
    await expect(page.getByTestId("ai-advisory-spinner")).toHaveCount(0);
    await page.screenshot({
      path: path.join(OUT, "ai-failed-report.png"),
      fullPage: true,
    });
  });

  test("AI pending loader keeps deterministic report visible", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/visual-review/ai-pending");
    // Deterministic report still fully present
    await expect(page.getByText(/Grade B/i).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /Findings/i })).toBeVisible();
    await expect(page.getByText(/Does not affect score/i)).toBeVisible();
    // Pending loader copy + a11y
    await expect(page.getByText(/Preparing AI guidance/i)).toBeVisible();
    await expect(
      page.getByText(/analyzing the audit findings and preparing prioritized remediation/i),
    ).toBeVisible();
    await expect(page.getByText(/score and findings are already complete/i)).toBeVisible();
    await expect(page.getByTestId("ai-advisory-spinner")).toBeVisible();
    await expect(page.getByTestId("ai-advisory-pending")).toHaveAttribute("role", "status");
    await expect(page.getByTestId("ai-advisory-pending")).toHaveAttribute("aria-live", "polite");
    await expect(page.getByTestId("ai-advisory-skeletons")).toBeVisible();
    // No false success / unavailable stack
    await expect(page.getByText(/AI guidance unavailable/i)).toHaveCount(0);
    await page.screenshot({
      path: path.join(OUT, "ai-pending-report.png"),
      fullPage: true,
    });
  });

  test("AI skipped and legacy do not show spinner", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/visual-review/ai-skipped");
    await expect(page.getByText(/not enabled for this audit/i)).toBeVisible();
    await expect(page.getByTestId("ai-advisory-spinner")).toHaveCount(0);

    await page.goto("/visual-review/ai-legacy");
    await expect(page.getByText(/unavailable for this earlier report/i)).toBeVisible();
    await expect(page.getByTestId("ai-advisory-spinner")).toHaveCount(0);
  });

  test("rejected state", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/visual-review/rejected");
    await expect(page.getByRole("heading", { name: /Target rejected/i })).toBeVisible();
    await page.screenshot({
      path: path.join(OUT, "rejected-state.png"),
      fullPage: true,
    });
  });

  test("timeout state", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/visual-review/timeout");
    await expect(page.getByRole("heading", { name: /Audit timed out/i })).toBeVisible();
    await page.screenshot({
      path: path.join(OUT, "timeout-state.png"),
      fullPage: true,
    });
  });

  test("report unavailable state", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/reports/nonexistenthandle000001");
    await expect(
      page.getByRole("heading", { name: /Report not available|Report unavailable/i }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await page.screenshot({
      path: path.join(OUT, "report-unavailable.png"),
      fullPage: true,
    });
  });
});
