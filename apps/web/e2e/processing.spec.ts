import { expect, test } from "@playwright/test";

/**
 * Processing page presentation — status poller UI without requiring a live audit.
 * The page mounts StatusPoller which will attempt API polling; we assert shell + steps.
 */
test.describe("processing page", () => {
  test("renders status shell and step indicators", async ({ page }) => {
    // Use a non-existent handle; poller shows running UI until terminal/error
    await page.goto("/audits/visualreviewhandle00001");
    await expect(
      page.getByRole("heading", { name: /Running your audit|Target rejected|Audit/i }),
    ).toBeVisible({
      timeout: 15_000,
    });
    // Step list is shown while not terminal; if API immediately errors, terminal/error UI appears
    const steps = page.getByRole("list", { name: /Audit progress steps/i });
    const tryAnother = page.getByRole("link", {
      name: /Try another URL|Return to audit form|Start a new audit/i,
    });
    const hasSteps = await steps.count();
    const hasCta = await tryAnother.count();
    expect(hasSteps + hasCta).toBeGreaterThan(0);
  });

  test("includes opaque-handle messaging", async ({ page }) => {
    await page.goto("/audits/visualreviewhandle00001");
    await expect(page.getByText(/opaque handle|Share links use an opaque handle/i)).toBeVisible({
      timeout: 15_000,
    });
    const body = await page.locator("body").innerText();
    expect(body).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });
});
