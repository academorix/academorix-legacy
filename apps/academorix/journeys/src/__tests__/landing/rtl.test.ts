import { expect, test, type Page } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * Arabic mirroring (apps/academorix/help/src/internal/standards/console-conventions.md → RTL rules). Every key page renders right-to-left at desktop
 * (1440) and phone (375) width with nothing spilling sideways, directional arrows flipped,
 * and the consent card at the bottom-START corner — the right in Arabic.
 */

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** The computed transform of an element flips the x axis (a mirrored icon). */
async function isMirrored(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .filter({ visible: true })
    .first()
    .evaluate((el) => {
      // Tailwind v4's scale utilities set the `scale` property; older ones a transform.
      const cs = getComputedStyle(el);
      if (cs.scale && cs.scale !== "none" && cs.scale.trim().startsWith("-")) return true;
      return cs.transform !== "none" && new DOMMatrixReadOnly(cs.transform).a < 0;
    });
}

const PAGES = ["/ar", "/ar/pricing", "/ar/ai"] as const;

for (const width of [1440, 375] as const) {
  test.describe(`Arabic at ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    for (const path of PAGES) {
      test(`${path} is right-to-left with no horizontal overflow`, async ({ page }) => {
        await openLanding(page, path);
        await declineConsent(page);
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        await expect(page.getByRole("heading", { level: 1 })).toContainText(/[؀-ۿ]/);
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
        // The page scrolls the whole way down without anything spilling sideways.
        await page.getByRole("contentinfo").scrollIntoViewIfNeeded();
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      });
    }

    test("the consent card sits at the bottom-start corner (right in Arabic)", async ({ page }) => {
      await openLanding(page, "/ar");
      const card = page.locator("[data-consent-banner]");
      await expect(card).toBeVisible();
      const box = (await card.boundingBox())!;
      const vw = page.viewportSize()!.width;
      expect(box.y + box.height).toBeGreaterThan(page.viewportSize()!.height - 40);
      if (width === 1440) {
        // A floating card on the right edge, clear of the bottom-end (left) controls.
        expect(box.x + box.width).toBeGreaterThan(vw - 40);
        expect(box.x).toBeGreaterThan(vw / 2);
      } else {
        // A bottom sheet with side insets.
        expect(box.x).toBeLessThan(20);
        expect(box.x + box.width).toBeGreaterThan(vw - 20);
      }
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    });

    test("the consent preferences' switches put an on thumb at the end (left)", async ({
      page,
    }) => {
      await openLanding(page, "/ar");
      const card = page.locator("[data-consent-banner]");
      await card.getByRole("button", { name: "خيارات" }).click(); // consent.choose (ar)
      // The preferences are a modal dialog. By name, not position: the always-on "Essential" row is
      // not a switch. The whole row is the switch's label, so its name is the label then the
      // description (a prefix match, as navigation.test.ts does with /^Analytics/).
      const sheet = page.getByRole("dialog", { name: "خياراتك" });
      const analytics = sheet.getByRole("switch", { name: /^التحليلات/ });
      const thumbSide = () =>
        analytics.evaluate((input) => {
          const sw = input.closest('[data-slot="switch"]')!;
          const t = sw.querySelector('[data-slot="switch-thumb"]')!.getBoundingClientRect();
          const c = sw.querySelector('[data-slot="switch-control"]')!.getBoundingClientRect();
          return t.x + t.width / 2 < c.x + c.width / 2 ? "left" : "right";
        });
      // Off: the thumb rests at the inline start (right in Arabic) …
      await expect(analytics).not.toBeChecked();
      expect(await thumbSide()).toBe("right");
      // … on: it travels to the inline end (left).
      await analytics.click({ force: true });
      await expect(analytics).toBeChecked();
      await expect.poll(thumbSide).toBe("left");
    });
  });
}

test.describe("Arabic landing details (1440px)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the footer mirrors: the brand row starts on the right, link columns run to its left", async ({
    page,
  }) => {
    await openLanding(page, "/ar");
    await declineConsent(page);
    const footer = page.getByRole("contentinfo");
    await footer.scrollIntoViewIfNeeded();
    const home = footer.getByRole("link", { name: /^الصفحة الرئيسية/ });
    const heading = (name: string) =>
      footer.getByRole("heading", { name, exact: true }).filter({ visible: true }).first();
    const [b, product, scale, solutions] = await Promise.all([
      home.boundingBox(),
      heading("المنتج").boundingBox(),
      heading("التوسّع").boundingBox(),
      heading("الحلول").boundingBox(),
    ]);
    // The brand and the first column start at the same (right) edge; the others follow to the left.
    expect(Math.abs(b!.x + b!.width - (product!.x + product!.width))).toBeLessThan(4);
    expect(scale!.x).toBeLessThan(product!.x);
    expect(solutions!.x).toBeLessThan(scale!.x);
    // The residency line and Book a demo sit at the end (left) of the brand row.
    const end = footer.getByRole("link", { name: "احجز عرضاً توضيحياً" }).first();
    expect((await end.boundingBox())!.x).toBeLessThan(b!.x);
  });

  test("the AI page's link arrows point the Arabic way (mirrored)", async ({ page }) => {
    await openLanding(page, "/ar/ai");
    await declineConsent(page);
    expect(await isMirrored(page, "a svg.rtl\\:-scale-x-100")).toBe(true);
  });

  test("the mega menu opens inside the viewport with mirrored arrows", async ({ page }) => {
    await openLanding(page, "/ar");
    await declineConsent(page);
    const trigger = page.getByRole("button", { name: "المنتج", exact: true }).first();
    const t = (await trigger.boundingBox())!;
    await trigger.click();
    const arrows = page.locator("svg.rtl\\:-scale-x-100").filter({ visible: true });
    await expect(arrows.first()).toBeVisible();
    expect(await isMirrored(page, "svg.rtl\\:-scale-x-100")).toBe(true);
    // The first menu sits at the right (start) of the Arabic header.
    expect(t.x).toBeGreaterThan(page.viewportSize()!.width / 2);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("prices read AED first, in order, inside the Arabic cards", async ({ page }) => {
    await openLanding(page, "/ar/pricing");
    await declineConsent(page);
    const cards = page.locator("#plans li[aria-labelledby]");
    await expect(cards).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const card = cards.nth(i);
      // The currency code before the amount, Latin digits, two decimals, set left to right.
      const price = card.locator("bdi").first();
      await expect(price).toHaveText(/^AED\s[\d,]+\.\d{2}$/);
      await expect(price).toHaveCSS("direction", "ltr");
      // "a month" follows the price in reading order: to its left in a right-to-left line.
      const unit = card.getByText("شهرياً", { exact: true }).first();
      expect((await unit.boundingBox())!.x).toBeLessThan((await price.boundingBox())!.x);
    }
  });
});
