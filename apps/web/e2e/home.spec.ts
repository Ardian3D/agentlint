import { expect, test } from "@playwright/test";

test.describe("landing page", () => {
  test("renders product identity and core sections", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/readiness audits/i);
    await expect(page.getByRole("heading", { name: /How it works/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /What is checked/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Safety by default/i })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Audit a public URL|Run audit/i }).first(),
    ).toBeVisible();

    const body = await page.locator("body").innerText();
    expect(body.toLowerCase()).not.toContain("hackathon");
    expect(body.toLowerCase()).not.toContain("judges");
    expect(body.toLowerCase()).not.toContain("prize");
  });

  test("form is keyboard accessible on audit page", async ({ page }) => {
    await page.goto("/audit");
    const url = page.getByLabel(/Public agent or API URL/i);
    await expect(url).toBeVisible();
    await url.focus();
    await expect(url).toBeFocused();
    await url.fill("not-a-url");
    await page.getByRole("checkbox").focus();
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: /Start readiness audit/i }).click();
    // Prefer form error text — Next.js route announcer also uses role=alert.
    await expect(page.locator("form p[role='alert']")).toBeVisible({ timeout: 10_000 });
  });
});

