import { expect, test } from "@playwright/test";

const FORBIDDEN = ["hackathon", "judges", "prize", "bounty", "award", "submission", "competition"];

test.describe("landing page", () => {
  test("renders product identity and core sections", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/readiness audits/i);
    await expect(page.getByRole("heading", { name: /How it works/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /What AgentLint checks/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Safety by default/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Clear limitations/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /A report you can act on/i })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Ready to audit a public endpoint/i }),
    ).toBeVisible();

    await expect(page.getByRole("link", { name: /Audit an API/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Run your first audit/i }).first()).toBeVisible();

    // Hero preview score includes text, not color alone
    await expect(page.getByText(/Grade B/i).first()).toBeVisible();

    const body = (await page.locator("body").innerText()).toLowerCase();
    for (const term of FORBIDDEN) {
      expect(body, `forbidden term: ${term}`).not.toContain(term);
    }
  });

  test("hero CTA navigates to audit form", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("link", { name: /Audit an API/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/audit/);
    await expect(page.getByLabel(/Public agent or API URL/i)).toBeVisible();
  });

  test("navbar mobile menu is accessible", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const openMenu = page.getByRole("button", { name: /Open menu/i });
    await expect(openMenu).toBeVisible();
    await openMenu.click();
    await expect(page.getByRole("navigation", { name: /Mobile/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /How it works/i }).last()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: /Mobile/i })).toHaveCount(0);
  });

  test("mobile viewport has no horizontal overflow", async ({ page }) => {
    for (const width of [360, 390, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        return doc.scrollWidth > doc.clientWidth + 1;
      });
      expect(overflow, `overflow at ${width}px`).toBe(false);
    }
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

  test("audit form helper copy explains URL policy", async ({ page }) => {
    await page.goto("/audit");
    await expect(page.getByText(/Must be a public HTTP\(S\) URL/i)).toBeVisible();
    await expect(page.getByText("Public only", { exact: true })).toBeVisible();
    await expect(page.getByText("No credentials", { exact: true })).toBeVisible();
    await expect(page.getByText("No query or fragment", { exact: true })).toBeVisible();
    await expect(page.getByText("Paths allowed", { exact: true })).toBeVisible();
  });
});
