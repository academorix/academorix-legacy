import { expect, test, type Page } from "@playwright/test";

/**
 * The sticky bars of a product page (owner, 25 Nov, ACA-2380): the header, the product bar and its
 * sub-nav, on /product/payments, left to right and right to left, light and dark, at 1440 and 768.
 *
 * 1. A sub-nav press scrolls smoothly to its section and lands it just under the bar (one jump under
 *    reduced motion).
 * 2. While the bar is pinned, a press on an EARLIER topic never brings the header back; a real
 *    scroll up brings it back only near the top of the page.
 * 3. One Book a demo of the two bars is on screen at every scroll position: the bar's while the
 *    header is hidden, the header's while it shows. (The hero's own button is the page's content,
 *    not a bar's, and is not counted.)
 * 4. The header's Book a demo is the brand's primary (lime) button, never the outline.
 * Also: exactly one current topic, and a hovered topic never looks current.
 */

const PAGE = "/product/payments";

const CONSENT = /^(Only what is needed|Necessary only|ما يلزم فقط|الضروري فقط)$/;

async function open(page: Page, path: string, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("theme", t);
    } catch {}
  }, theme);
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const consent = page.locator("[data-consent-banner]").getByRole("button", { name: CONSENT });
  if (await consent.isVisible().catch(() => false)) await consent.click();
}

/** The page's own scroll to a section has ended (section-scroll.ts clears the mark). */
async function settled(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.hasAttribute("data-nav-scroll")))
    .toBe(false);
  // the bar's action waits for the header's slide (--motion-sweep, 420 ms)
  await page.waitForTimeout(600);
}

/** The bars' Book a demo buttons that a visitor can see right now. */
function visibleBarActions(page: Page) {
  return page.evaluate(() => {
    const seen = (el: Element | null) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      if (cs.visibility !== "visible" || cs.display === "none" || Number(cs.opacity) === 0)
        return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 1 && r.top < window.innerHeight - 1;
    };
    return [
      document.querySelector(".lk-head-cta"),
      document.querySelector("[data-pbar] .lk-pbar-cta a"),
    ].filter(seen).length;
  });
}

function headerShown(page: Page) {
  return page.evaluate(() => {
    const head = document.querySelector(".ld-header");
    return !!head && head.getBoundingClientRect().bottom > 1;
  });
}

/** The topics of this page (anchors), in order. */
async function topics(page: Page) {
  return page
    .locator('[data-pbar] .lk-pbar-topics a.lk-pbar-t[href^="#"]:not([href="#main"])')
    .evaluateAll((as) => as.map((a) => (a.getAttribute("href") ?? "").slice(1)).filter(Boolean));
}

function currentCount(page: Page) {
  return page
    .locator('[data-pbar] :is(.lk-pbar-t, .lk-pbar-mi)[aria-current]:not([aria-current="false"])')
    .evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).length);
}

/** Press a topic: the visible link in the bar, or the same one under More where it has folded. */
async function press(page: Page, id: string) {
  const link = page.locator(`[data-pbar] .lk-pbar-topics a[href="#${id}"]`);
  if (await link.isVisible()) {
    await link.click();
    return;
  }
  await page.locator("[data-pbar] .lk-pbar-more-wrap > button").click();
  await page.locator(`[data-pbar] .lk-pbar-more-wrap a[href="#${id}"]`).click();
}

for (const width of [1440, 768]) {
  for (const dir of ["ltr", "rtl"] as const) {
    for (const theme of ["light", "dark"] as const) {
      test.describe(`sticky bars, ${width} px, ${dir}, ${theme}`, () => {
        test.use({ viewport: { width, height: 900 } });
        const path = dir === "rtl" ? `/ar${PAGE}` : PAGE;

        test("press, scroll and the one Book a demo", async ({ page }) => {
          await open(page, path, theme);
          const ids = await topics(page);
          expect(ids.length).toBeGreaterThanOrEqual(3);

          // At the top: the header shows with its lime Book a demo, the only one of the bars.
          expect(await headerShown(page)).toBe(true);
          expect(await visibleBarActions(page)).toBe(1);
          const cta = page.locator(".lk-head-cta");
          await expect(cta).toHaveClass(/button--primary/);
          const lime = await page.evaluate(() => {
            const probe = document.createElement("span");
            probe.style.background = "var(--accent)";
            document.querySelector(".ld-header")!.append(probe);
            const c = getComputedStyle(probe).backgroundColor;
            probe.remove();
            return c;
          });
          await expect(cta).toHaveCSS("background-color", lime);
          expect(await currentCount(page)).toBe(1);

          // (1) A press on a later topic scrolls smoothly and lands the section under the bar.
          const later = ids[ids.length - 1]!;
          const start = await page.evaluate(() => window.scrollY);
          const trail = page.evaluate(
            () =>
              new Promise<number[]>((done) => {
                const ys: number[] = [];
                const tick = () => {
                  ys.push(window.scrollY);
                  if (ys.length < 30) requestAnimationFrame(tick);
                  else done(ys);
                };
                requestAnimationFrame(tick);
              }),
          );
          await press(page, later);
          const ys = await trail;
          await settled(page);
          const end = await page.evaluate(() => window.scrollY);
          expect(end).toBeGreaterThan(start);
          // smooth: the page passes through positions between where it was and where it stops
          const between = new Set(ys.filter((y) => y > start + 1 && y < end - 1).map(Math.round));
          expect(between.size).toBeGreaterThan(2);
          const landing = await page.evaluate((id) => {
            const bar = document.querySelector("[data-pbar]")!.getBoundingClientRect();
            const s = document.getElementById(id)!.getBoundingClientRect();
            const max = document.documentElement.scrollHeight - window.innerHeight;
            return { top: s.top, bar: bar.bottom, atEnd: window.scrollY >= max - 1 };
          }, later);
          expect(landing.top).toBeGreaterThanOrEqual(landing.bar - 1);
          if (!landing.atEnd) expect(landing.top).toBeLessThanOrEqual(landing.bar + 4);
          await expect(page).toHaveURL(new RegExp(`#${later}$`));
          // the header went, the bar's Book a demo is the one on screen, one topic is current
          expect(await headerShown(page)).toBe(false);
          expect(await visibleBarActions(page)).toBe(1);
          expect(await currentCount(page)).toBe(1);

          // (2) A press on an EARLIER topic never brings the header back, at any frame of its scroll.
          const earlier = ids[1]!;
          const watch = page.evaluate(
            () =>
              new Promise<boolean>((done) => {
                let revealed = false;
                let frames = 0;
                const head = document.querySelector(".ld-header")!;
                const tick = () => {
                  if (head.getBoundingClientRect().bottom > 1) revealed = true;
                  if (++frames < 90) requestAnimationFrame(tick);
                  else done(revealed);
                };
                requestAnimationFrame(tick);
              }),
          );
          await press(page, earlier);
          expect(await watch).toBe(false);
          await settled(page);
          expect(await headerShown(page)).toBe(false);
          expect(await visibleBarActions(page)).toBe(1);
          expect(await currentCount(page)).toBe(1);
          await expect(
            page.locator(`[data-pbar] .lk-pbar-topics a[href="#${earlier}"]`),
          ).toHaveAttribute("aria-current", "location");

          // A hovered topic never looks current: no tint, no lit edge, not the current one's colour.
          const other = page.locator(
            `[data-pbar] .lk-pbar-topics a.lk-pbar-t[href^="#"]:not([aria-current]):visible`,
          );
          const hovered = other.first();
          await hovered.hover();
          const now = page.locator(`[data-pbar] .lk-pbar-topics a[href="#${earlier}"]`);
          const look = async (l: typeof now) =>
            l.evaluate((el) => {
              const cs = getComputedStyle(el);
              return { bg: cs.backgroundColor, ring: cs.boxShadow, weight: cs.fontWeight };
            });
          const [h, c] = [await look(hovered), await look(now)];
          expect(h.bg).not.toBe(c.bg);
          expect(h.ring).toBe("none");
          expect(Number(h.weight)).toBeLessThan(Number(c.weight));
          expect(await currentCount(page)).toBe(1);
          await page.mouse.move(2, 450);

          // (3) A real scroll up in the middle of the page keeps the header away (one Book a demo).
          for (let i = 0; i < 3; i++) {
            await page.mouse.wheel(0, -160);
            await page.waitForTimeout(120);
          }
          await page.waitForTimeout(600);
          if ((await page.evaluate(() => window.scrollY)) > 200) {
            expect(await headerShown(page)).toBe(false);
            expect(await visibleBarActions(page)).toBe(1);
          }

          // Scrolled up past the bar's start (the top of the page), the header is back and the bar
          // has dropped its own action.
          while ((await page.evaluate(() => window.scrollY)) > 0) {
            await page.mouse.wheel(0, -900);
            await page.waitForTimeout(80);
          }
          await page.waitForTimeout(600);
          expect(await headerShown(page)).toBe(true);
          expect(await visibleBarActions(page)).toBe(1);
          expect(await currentCount(page)).toBe(1);

          // And on the way down again, at several places, still exactly one.
          for (const y of [60, 400, 1200, 2400]) {
            await page.mouse.wheel(0, y - (await page.evaluate(() => window.scrollY)));
            await page.waitForTimeout(700);
            expect(await visibleBarActions(page), `at ${y} px`).toBe(1);
            expect(await currentCount(page), `at ${y} px`).toBe(1);
          }
        });
      });
    }
  }
}

test.describe("sticky bars, reduced motion", () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

  test("a sub-nav press jumps at once and lands under the bar", async ({ page }) => {
    await open(page, PAGE, "light");
    const ids = await topics(page);
    const later = ids[ids.length - 1]!;
    await press(page, later);
    // one jump: the page is where it stops on the next frame
    const two = await page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const a = window.scrollY;
          requestAnimationFrame(() => done([a, window.scrollY]));
        }),
    );
    expect(Math.abs(two[1]! - two[0]!)).toBeLessThan(1);
    await settled(page);
    expect(await headerShown(page)).toBe(false);
    expect(await visibleBarActions(page)).toBe(1);
  });
});
