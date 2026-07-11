import { expect, test } from "@playwright/test";

test.describe("homepage smoke", () => {
  test("renders AgentLint and stays within desktop viewport", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    await expect(page.getByRole("heading", { name: /Readiness audits/i })).toBeVisible();
    await expect(page.getByText("AgentLint").first()).toBeVisible();

    const bodyText = (await page.locator("body").innerText()).toLowerCase();
    for (const term of ["hackathon", "judges", "prize pool", "submission project"]) {
      expect(bodyText).not.toContain(term);
    }

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
  });

  test("does not overflow on mobile viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByText("AgentLint").first()).toBeVisible();

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
  });
});
