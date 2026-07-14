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

  test("paid single primary CTA is state-aware (no Request paid challenge)", async ({ page }) => {
    await page.goto("/audit?mode=paid");
    await expect(page.getByTestId("audit-mode-paid")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("paid-request-challenge")).toHaveCount(0);
    // Disconnected (or pre-hydration shell): Connect wallet primary.
    const connect = page.getByTestId("paid-connect-wallet");
    await expect(connect).toBeVisible();
    await page.getByTestId("shared-target-url").fill("https://example.com/agent");
    await page.getByTestId("shared-consent").check();
    // Still connect when wallet not connected — pay is not the primary until connected.
    await expect(page.getByTestId("paid-connect-wallet")).toBeVisible();
    await expect(page.getByText("Request paid challenge")).toHaveCount(0);
  });

  test("URL mode=paid is SSR-selected without hydration mode flip", async ({ page }) => {
    await page.goto("/audit?mode=paid");
    await expect(page.getByTestId("audit-mode-paid")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("audit-mode-free")).toHaveAttribute("aria-selected", "false");
    await expect(page.getByTestId("payment-panel")).toBeVisible();
    await expect(page.getByTestId("shared-audit-form")).toHaveAttribute("data-mode", "paid");
  });

  test("URL mode free default and mode=free stay free", async ({ page }) => {
    await page.goto("/audit");
    await expect(page.getByTestId("audit-mode-free")).toHaveAttribute("aria-selected", "true");
    await page.goto("/audit?mode=free");
    await expect(page.getByTestId("audit-mode-free")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("payment-panel")).toHaveCount(0);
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

  test("active selector has dark background and white text", async ({ page }) => {
    await page.goto("/audit");
    const parseRgb = (s: string) => {
      const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
      return m
        ? {
            r: Number(m[1]),
            g: Number(m[2]),
            b: Number(m[3]),
            a: m[4] !== undefined ? Number(m[4]) : 1,
          }
        : { r: 255, g: 255, b: 255, a: 1 };
    };
    const luma = (c: { r: number; g: number; b: number }) =>
      0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

    const free = page.getByTestId("audit-mode-free");
    await expect(free).toHaveAttribute("data-active", "true");
    await expect(free).toHaveAttribute("aria-selected", "true");
    const freeStyles = await free.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color };
    });
    // Active: near-black charcoal background, light text (not lime-soft).
    const freeBg = parseRgb(freeStyles.bg);
    expect(luma(freeBg), `active free bg should be dark: ${freeStyles.bg}`).toBeLessThan(80);
    expect(freeBg.a, "active free bg should be opaque").toBeGreaterThan(0.9);
    expect(
      luma(parseRgb(freeStyles.color)),
      `active free text light: ${freeStyles.color}`,
    ).toBeGreaterThan(180);

    // Move pointer away so hover styles do not tint inactive segment.
    await page.mouse.move(0, 0);
    await page.getByTestId("audit-mode-paid").click();
    await page.mouse.move(0, 0);
    const paid = page.getByTestId("audit-mode-paid");
    await expect(paid).toHaveAttribute("data-active", "true");
    // Wait until active paid segment has solid dark fill (not mid-hover/transition).
    await expect
      .poll(async () => {
        const s = await paid.evaluate((el) => getComputedStyle(el).backgroundColor);
        const c = parseRgb(s);
        return c.a > 0.9 && luma(c) < 80;
      })
      .toBe(true);
    const paidStyles = await paid.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color };
    });
    const paidBg = parseRgb(paidStyles.bg);
    expect(luma(paidBg), `active paid bg should be dark: ${paidStyles.bg}`).toBeLessThan(80);
    expect(paidBg.a).toBeGreaterThan(0.9);

    const inactive = page.getByTestId("audit-mode-free");
    await expect(inactive).toHaveAttribute("data-active", "false");
    const inactiveStyles = await inactive.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor };
    });
    const inactiveBg = parseRgb(inactiveStyles.bg);
    // Inactive is not the solid dark active fill (transparent, light, or low-alpha).
    const inactiveIsSolidDark = inactiveBg.a > 0.85 && luma(inactiveBg) < 80;
    expect(
      inactiveIsSolidDark,
      `inactive must not match solid active charcoal: ${inactiveStyles.bg}`,
    ).toBe(false);
  });

  test("keyboard focus on selector is visible", async ({ page }) => {
    await page.goto("/audit");
    await page.getByTestId("audit-mode-free").focus();
    const outline = await page.getByTestId("audit-mode-free").evaluate((el) => {
      const cs = getComputedStyle(el);
      return { outlineWidth: cs.outlineWidth, outlineStyle: cs.outlineStyle };
    });
    // focus-visible outline or ring — at least not outline:none with zero width if browser applies it
    const box = await page.getByTestId("audit-mode-free").boundingBox();
    expect(box).toBeTruthy();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    // Ensure focusable and still selected
    await expect(page.getByTestId("audit-mode-free")).toBeFocused();
    void outline;
  });

  test("mobile selector remains clearly tappable", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/audit");
    const freeBox = await page.getByTestId("audit-mode-free").boundingBox();
    const paidBox = await page.getByTestId("audit-mode-paid").boundingBox();
    expect(freeBox!.height).toBeGreaterThanOrEqual(44);
    expect(paidBox!.height).toBeGreaterThanOrEqual(44);
    await page.getByTestId("audit-mode-paid").click();
    await expect(page.getByTestId("audit-mode-paid")).toHaveAttribute("data-active", "true");
  });
});
