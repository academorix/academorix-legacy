import { expect, test, type Page } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * The Academorix AI sidekick band on the home page (ACA-2386, apps/web/components/land/sections/home/
 * ai-sidekick; spec /work/state/specs/ui/ai-sidekick/SPEC.md). It renders in English, Arabic and Persian at a
 * phone's and a desktop's width with no sideways scroll; the trust strip says where AI answers come
 * from (the United States) and never claims the data stays in the UAE (ACA-2253); the tabs move with
 * the arrow keys, Home and End; under reduced motion every role shows its finished answer and nothing
 * advances on its own. The play order itself is unit-tested (apps/web/scripts/ai-sidekick-machine.test.mjs).
 */

// Arabic and Persian: the band and every demo read the page's language and mirror (dir from
// LOCALE_META, never only for Arabic); the role names are the website dictionaries' words.
const LOCALES = [
  { path: "/", dir: "ltr", title: /sidekick/i, us: /United States/, roles: ["Owner", "Coach"] },
  { path: "/ar", dir: "rtl", title: /الذكي/, us: /الولايات المتحدة/, roles: ["المالك", "المدرّب"] },
  { path: "/fa", dir: "rtl", title: /دستیار/, us: /ایالات متحده/, roles: ["مالک", "مربی"] },
] as const;

const WIDTHS = [375, 1440] as const;

async function openBand(page: Page, path: string) {
  await openLanding(page, path);
  await declineConsent(page);
  const band = page.locator("section.aisk, .aisk").first();
  await band.scrollIntoViewIfNeeded();
  return band;
}

function noSidewaysScroll(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
}

for (const loc of LOCALES) {
  for (const width of WIDTHS) {
    test(`renders whole in ${loc.dir} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 600 ? 812 : 900 });
      const band = await openBand(page, loc.path);
      await expect(band.getByRole("heading", { level: 2 })).toHaveText(loc.title);
      const trust = band.locator(".aisk-trust li");
      await expect(trust).toHaveCount(3);
      await expect(trust.nth(2)).toHaveText(loc.us);
      await expect(band).not.toContainText(/UAE|الإمارات/);
      await expect(band.getByRole("tab")).toHaveCount(4);
      // every demo takes the page's direction: the owner's, coach's and Vision's frames, the phone
      for (const frame of [".aiso", ".aisc", ".aisv", ".aisf-screen"])
        await expect(band.locator(frame).first()).toHaveAttribute("dir", loc.dir);
      expect(await noSidewaysScroll(page)).toBe(true);
    });
  }
}

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  for (const loc of LOCALES) {
    test(`each role shows its finished answer and stays put (${loc.dir})`, async ({ page }) => {
      const band = await openBand(page, loc.path);
      const stage = band.locator(".aisk-stage");
      // the role cards show at once; nothing starts on its own
      await expect(band.locator(".aisk-role")).toHaveCount(4);
      await page.waitForTimeout(1500);
      await expect(stage).toHaveAttribute("data-view", "intro");

      await band.locator(".aisk-role").first().click();
      await expect(stage).toHaveAttribute("data-view", "owner");
      // the owner's answer is finished: its approval card is there
      await expect(band.locator(".aisk-panel[data-on]")).toBeVisible();
      await page.waitForTimeout(5000);
      await expect(stage).toHaveAttribute("data-view", "owner");

      // the tabs: arrow keys (mirrored right to left), End and Home
      const owner = band.getByRole("tab", { name: loc.roles[0] });
      await owner.focus();
      await page.keyboard.press(loc.dir === "rtl" ? "ArrowLeft" : "ArrowRight");
      await expect(band.getByRole("tab", { name: loc.roles[1] })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(stage).toHaveAttribute("data-view", "coach");
      await page.keyboard.press("End");
      await expect(stage).toHaveAttribute("data-view", "vision");
      await page.keyboard.press("Home");
      await expect(stage).toHaveAttribute("data-view", "owner");
    });
  }
});

test("Skip to the answer finishes the playing role", async ({ page }) => {
  const band = await openBand(page, "/");
  const stage = band.locator(".aisk-stage");
  await page.mouse.move(2, 4);
  await band.locator(".aisk-role").nth(1).click();
  await expect(stage).toHaveAttribute("data-view", "coach");
  const skip = band.getByRole("button", { name: "Skip to the answer" });
  await expect(skip).toBeEnabled();
  await skip.click();
  await expect(stage).toHaveAttribute("data-phase", "hold");
  await expect(band.getByRole("button", { name: "Replay" })).toBeEnabled();
});
