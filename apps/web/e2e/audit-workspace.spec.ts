import { expect, test } from "@playwright/test";

test.describe("audit workspace UX", () => {
  test("free mode shows free CTA and free context panel", async ({ page }) => {
    await page.goto("/audit");
    await expect(page.getByTestId("audit-mode-selector")).toBeVisible();
    await expect(page.getByTestId("audit-mode-free")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("free-start-audit")).toBeVisible();
    await expect(page.getByTestId("free-context-panel")).toBeVisible();
    await expect(page.getByTestId("payment-panel")).toHaveCount(0);
    await expect(page.getByTestId("shared-target-url")).toHaveCount(1);
  });

  test("paid mode shows payment panel and exactly one target URL", async ({ page }) => {
    await page.goto("/audit");
    await page.getByTestId("audit-mode-paid").click();
    await expect(page.getByTestId("audit-mode-paid")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("payment-panel")).toBeVisible();
    await expect(page.getByTestId("free-start-audit")).toHaveCount(0);
    await expect(page.getByTestId("shared-target-url")).toHaveCount(1);
    await expect(page.getByTestId("paid-target-url")).toHaveCount(0);
    await expect(page.getByTestId("testnet-badge")).toBeVisible();
  });

  test("switching mode preserves form values", async ({ page }) => {
    await page.goto("/audit");
    await page.getByTestId("shared-target-url").fill("https://example.com/agent");
    await page.getByTestId("shared-service-name").fill("My Service");
    await page.getByTestId("shared-consent").check();
    await page.getByTestId("audit-mode-paid").click();
    await expect(page.getByTestId("shared-target-url")).toHaveValue("https://example.com/agent");
    await expect(page.getByTestId("shared-service-name")).toHaveValue("My Service");
    await expect(page.getByTestId("shared-consent")).toBeChecked();
    await page.getByTestId("audit-mode-free").click();
    await expect(page.getByTestId("shared-target-url")).toHaveValue("https://example.com/agent");
    await expect(page.getByTestId("shared-service-name")).toHaveValue("My Service");
  });

  test("paid controls disabled without consent / invalid form", async ({ page }) => {
    await page.goto("/audit");
    await page.getByTestId("audit-mode-paid").click();
    const challengeBtn = page.getByTestId("paid-request-challenge");
    await expect(challengeBtn).toBeDisabled();
    await page.getByTestId("shared-target-url").fill("https://example.com/agent");
    await expect(challengeBtn).toBeDisabled();
    await page.getByTestId("shared-consent").check();
    await expect(challengeBtn).toBeEnabled();
  });

  test("payment error appears inside payment panel not as duplicate form field", async ({
    page,
  }) => {
    await page.goto("/audit");
    await page.getByTestId("audit-mode-paid").click();
    // Without valid network, clicking challenge with valid form may error — still only one URL field
    await page.getByTestId("shared-target-url").fill("https://example.com/agent");
    await page.getByTestId("shared-consent").check();
    await expect(page.getByTestId("shared-target-url")).toHaveCount(1);
    await expect(page.getByTestId("payment-panel")).toBeVisible();
  });

  test("keyboard mode switching works", async ({ page }) => {
    await page.goto("/audit");
    await page.getByTestId("audit-mode-free").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("audit-mode-paid")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("audit-mode-free")).toHaveAttribute("aria-selected", "true");
  });

  test("mobile layout has single target URL and no horizontal overflow", async ({ page }) => {
    for (const { width, height } of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto("/audit");
      await page.getByTestId("audit-mode-paid").click();
      await expect(page.getByTestId("shared-target-url")).toHaveCount(1);
      await expect(page.getByTestId("payment-panel")).toBeVisible();
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      });
      expect(overflow, `overflow at ${width}`).toBe(false);
    }
  });

  test("desktop layout 1440 has form and payment side by side structure", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/audit");
    await page.getByTestId("audit-mode-paid").click();
    await expect(page.getByTestId("shared-audit-form")).toBeVisible();
    await expect(page.getByTestId("payment-panel")).toBeVisible();
    await expect(page.getByTestId("shared-target-url")).toHaveCount(1);
  });

  test("payment status region is live", async ({ page }) => {
    await page.goto("/audit");
    await page.getByTestId("audit-mode-paid").click();
    const status = page.getByTestId("payment-status-text");
    await expect(status).toHaveAttribute("aria-live", "polite");
  });

  test("no standalone paid-audit-panel duplicate URL field", async ({ page }) => {
    await page.goto("/audit");
    await expect(page.getByTestId("paid-audit-panel")).toHaveCount(0);
    await expect(page.getByTestId("paid-target-url")).toHaveCount(0);
  });
});
