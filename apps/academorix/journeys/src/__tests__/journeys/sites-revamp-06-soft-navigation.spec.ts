import { expect, test, type Page } from "@playwright/test";

import { ELITE_SITE } from "../support/sites-revamp/env";

/*
 * Sites revamp, journey 6: moving between the pages of one academy site is a soft navigation
 * (next/link), not a document load. A marker set on `window` survives every step, the browser's
 * navigation timing keeps its one entry, no further document is requested, the header never
 * leaves the page, a new page starts at the top with focus on its heading and its title in a
 * polite live region; Back and Forward work; the language switch, the visitor's theme, the closed
 * app banner and the phone menu behave. Read-only; the public site never sets a cookie.
 *
 * Not here: the editor's preview and a widget frame stay documents of their own (SiteNavLink gives
 * them a plain anchor); a frame needs a publishable key and a framing parent page, so that rule is
 * pinned in apps/sites/renderer/scripts/__tests__/site-spa.test.mjs instead.
 */

const LANGUAGES = [
  { code: "en", prefix: "", dir: "ltr" },
  { code: "ar", prefix: "/ar", dir: "rtl" },
] as const;

/** What a document load would reset: counted from the first load of the test. */
async function watch(page: Page) {
  const documents: string[] = [];
  page.on("request", (r) => {
    if (r.resourceType() === "document") documents.push(r.url());
  });
  await page.evaluate(() => {
    const w = window as unknown as { __st: string };
    w.__st = "kept";
    document.querySelector(".st-head")?.setAttribute("data-marker", "x");
  });
  return documents;
}

/** Nothing was reloaded: the marker, one navigation entry, no second document request. */
async function expectSoft(page: Page, documents: string[]) {
  const state = await page.evaluate(() => ({
    marker: (window as unknown as { __st?: string }).__st,
    navigations: performance.getEntriesByType("navigation").length,
  }));
  expect(state.marker, "window kept its marker: no document load").toBe("kept");
  expect(state.navigations, "navigation timing keeps its one entry").toBe(1);
  expect(documents, "no document was requested after the first load").toHaveLength(0);
}

for (const { code, prefix, dir } of LANGUAGES) {
  test.describe(`soft navigation, ${code}`, () => {
    test("home, programmes, timetable, a branch, Back and Forward", async ({ page, context }) => {
      await page.goto(`${ELITE_SITE}${prefix}/`);
      await expect(page.locator("html")).toHaveAttribute("lang", code);
      await expect(page.locator("html")).toHaveAttribute("dir", dir);
      const documents = await watch(page);
      const menu = page.locator("nav.st-nav");
      const status = page.locator("[data-st-route-status]");

      const steps = [
        { link: menu.locator(`a[href="${prefix}/programmes"]`), url: `${prefix}/programmes` },
        { link: menu.locator(`a[href="${prefix}/timetable"]`), url: `${prefix}/timetable` },
        { link: menu.locator(`a[href="${prefix}/branches"]`), url: `${prefix}/branches` },
        { link: page.locator(`main a[href^="${prefix}/branches/"]`).first(), url: null },
      ];
      const seen: string[] = [];
      for (const step of steps) {
        await page.evaluate(() => window.scrollTo(0, 700));
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
        await step.link.click();
        if (step.url) await expect(page).toHaveURL(new RegExp(`${step.url}$`));
        else await expect(page).toHaveURL(new RegExp(`${prefix}/branches/[^/?]+$`));
        const title = (await page.title()).trim();
        await expect(page.locator("#content h1")).toHaveCount(1);
        // a new page starts at the top, and focus is on its heading
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        await expect(page.locator("#content h1")).toBeFocused();
        // the page's title, said politely, in the page's language
        await expect(status).toHaveText(title);
        await expect(status).toHaveAttribute("aria-live", "polite");
        await expect(status).toHaveAttribute("lang", code);
        // the header stayed a header, the language and direction held
        await expect(page.locator("html")).toHaveAttribute("lang", code);
        await expect(page.locator("html")).toHaveAttribute("dir", dir);
        await expectSoft(page, documents);
        seen.push(new URL(page.url()).pathname);
      }

      // Back and Forward walk the same steps without loading a document
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${prefix}/branches$`));
      await expectSoft(page, documents);
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${prefix}/timetable$`));
      await expectSoft(page, documents);
      await page.goForward();
      await expect(page).toHaveURL(new RegExp(`${prefix}/branches$`));
      await page.goForward();
      await expect(page).toHaveURL(new RegExp(`${prefix}/branches/[^/?]+$`));
      expect(new URL(page.url()).pathname).toBe(seen.at(-1));
      await expectSoft(page, documents);

      expect(await context.cookies(), "a public site never sets a cookie").toEqual([]);
    });

    test("the logo, a section link and a fragment keep the page soft", async ({ page }) => {
      await page.goto(`${ELITE_SITE}${prefix}/timetable`);
      const documents = await watch(page);
      await page.locator("header a.st-logo").first().click();
      await expect(page).toHaveURL(new RegExp(`${prefix || "/"}$`));
      await expect(page.locator("#content h1")).toHaveCount(1);
      await expectSoft(page, documents);
      // a menu link with a fragment lands on the fragment's section, not the top
      await page.locator(`nav.st-nav a[href="${prefix}/programmes#s-fees"]`).click();
      await expect(page).toHaveURL(new RegExp(`${prefix}/programmes#s-fees$`));
      await expect
        .poll(async () =>
          page.evaluate(() => document.getElementById("s-fees")?.getBoundingClientRect().top ?? -1),
        )
        .toBeLessThan(400);
      await expectSoft(page, documents);
    });
  });
}

test.describe("soft navigation: language, theme, banner, phone menu", () => {
  test("the language switch is soft; the visitor's dark choice never flashes back", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("st-theme", "dark");
      } catch {
        /* no storage in this context: the test then checks the site's own mode only */
      }
    });
    await page.goto(`${ELITE_SITE}/`);
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    const documents = await watch(page);
    // every frame between the click and the end: <html> never loses the visitor's dark class
    await page.evaluate(() => {
      const w = window as unknown as { __frames: boolean[]; __run: boolean };
      w.__frames = [];
      w.__run = true;
      const tick = () => {
        w.__frames.push(document.documentElement.classList.contains("dark"));
        if (w.__run) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.locator(".st-headtools a.st-lang").click();
    await expect(page).toHaveURL(/\/ar\/?$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("#content h1")).toBeFocused();
    await expect(page.locator("[data-st-route-status]")).toHaveText(/\S/);
    await expectSoft(page, documents);
    await page.evaluate(() => {
      (window as unknown as { __run: boolean }).__run = false;
    });
    const frames = await page.evaluate(
      () => (window as unknown as { __frames: boolean[] }).__frames,
    );
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every(Boolean), "dark on every painted frame of the language switch").toBe(true);
    // and back to English, which drops the prefix
    await page.locator(".st-headtools a.st-lang").click();
    await expect(page).toHaveURL(/elite\.localhost:\d+\/?$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expectSoft(page, documents);
  });

  test("phone: the closed app banner never shows again, and the menu closes on a link", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: "en-GB",
    });
    await context.addInitScript(() => {
      try {
        window.localStorage.setItem("academorix.appbar.closed", "1");
      } catch {
        /* no storage */
      }
    });
    const page = await context.newPage();
    try {
      await page.goto(`${ELITE_SITE}/`);
      const documents = await watch(page);
      // sample every frame: the banner (a closed one) is never visible while the page changes
      await page.evaluate(() => {
        const w = window as unknown as { __shown: number; __run: boolean };
        w.__shown = 0;
        w.__run = true;
        const tick = () => {
          const bar = document.querySelector<HTMLElement>("[data-st-appbar]");
          if (bar && bar.getClientRects().length > 0) w.__shown += 1;
          if (w.__run) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const menu = page.getByRole("dialog", { name: "Menu" });
      await page.locator("summary.st-menubtn").click();
      await expect(menu).toBeVisible();
      await menu.getByRole("link", { name: "Timetable" }).click();
      await expect(page).toHaveURL(/\/timetable$/);
      await expect(page.locator("#content h1")).toBeFocused();
      await expect(menu).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
      await expectSoft(page, documents);
      await page.locator("summary.st-menubtn").click();
      await menu.getByRole("link", { name: "Branches" }).click();
      await expect(page).toHaveURL(/\/branches$/);
      await expect(menu).toBeHidden();
      await expectSoft(page, documents);
      const shown = await page.evaluate(() => {
        const w = window as unknown as { __shown: number; __run: boolean };
        w.__run = false;
        return w.__shown;
      });
      expect(shown, "a closed app banner was drawn on a frame").toBe(0);
    } finally {
      await context.close();
    }
  });
});
