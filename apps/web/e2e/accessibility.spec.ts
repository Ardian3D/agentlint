import { expect, test } from "@playwright/test";

test.describe("accessibility baseline", () => {
  test("landing has main landmark and labeled form controls", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("main#main-content")).toBeVisible();
    await expect(page.getByLabel(/Public agent or API URL/i)).toBeVisible();
    // Score/grade on example preview includes text, not color alone
    await expect(page.getByText(/Grade B/i)).toBeVisible();
  });

  test("audit form associates errors with input", async ({ page }) => {
    await page.goto("/audit");
    await expect(page.getByLabel(/Public agent or API URL/i)).toBeVisible();
    await page.getByRole("button", { name: /Start readiness audit/i }).click();
    // Prefer form error text — Next.js route announcer also uses role=alert.
    const formError = page.locator("form p[role='alert']");
    await expect(formError).toBeVisible({ timeout: 10_000 });
    await expect(formError).toContainText(/public HTTP or HTTPS URL|authorized/i);
  });
});

