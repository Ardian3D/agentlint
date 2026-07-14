import { expect, test } from "@playwright/test";

/**
 * Route resolution for /audits/[publicHandle].
 * Does not require a live paid settlement — uses handle format + API error mapping.
 */
test.describe("audit status route resolution", () => {
  test("valid opaque handle format mounts status page (not global Page not found)", async ({
    page,
  }) => {
    // Backend generatePublicHandle format: 22-char base64url
    await page.goto("/audits/visualreviewhandle00001");
    await expect(page.getByRole("heading", { name: /Page not found/i })).toHaveCount(0, {
      timeout: 15_000,
    });
    // Either processing shell or confirmed missing (API 404) — never bare Next not-found.
    const running = page.getByRole("heading", { name: /Running your audit/i });
    const missing = page.getByRole("heading", { name: /Audit not found/i });
    await expect(running.or(missing)).toBeVisible({ timeout: 15_000 });
  });

  test("underscore and hyphen in handle are accepted by the route", async ({ page }) => {
    await page.goto("/audits/abcdefghijklmnop_q-rs01");
    await expect(page.getByRole("heading", { name: /Page not found/i })).toHaveCount(0, {
      timeout: 10_000,
    });
    await expect(
      page.getByRole("heading", { name: /Running your audit|Audit not found/i }),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("internal UUID is not accepted as public handle", async ({ page }) => {
    await page.goto("/audits/11111111-1111-4111-8111-111111111111");
    await expect(page.getByRole("heading", { name: /Audit not found/i })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(/opaque handle|internal identifiers/i)).toBeVisible();
  });

  test("requirementId is not accepted as public handle", async ({ page }) => {
    await page.goto("/audits/req_EAGLokflSfABCDEFGH");
    await expect(page.getByRole("heading", { name: /Audit not found/i })).toBeVisible({
      timeout: 10_000,
    });
  });

  test("short invalid handle shows safe empty state", async ({ page }) => {
    await page.goto("/audits/tooshort");
    await expect(page.getByRole("heading", { name: /Audit not found/i })).toBeVisible({
      timeout: 10_000,
    });
  });
});
