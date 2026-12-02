import { expect, test, type Page } from "@playwright/test";

/**
 * The sticky bars of a product page (owner, 25 Nov, ACA-2380): the header, the product bar and its
 * sub-nav, on /product/payments, left to right and right to left, light and dark, at 1440 and 768.
 *
 * 1. A sub-nav press scrolls smoothly to its section and lands it just under the bar (one jump under
 *    reduced motion).
 * 2. While the bar is pinned, a press on an EARLIER topic never brings the header back. A real
 *    scroll up brings it back after 10 px of upward travel wherever the page is (owner round 2,
 *    ACA-2449: one top-stack controller, `decideHead` in shell/top-stack-state.ts; the pinned-bar
 *    rule that kept the header away is gone).
 * 3. Never two Book a demo buttons of the bars on screen: the header's while it shows, none while it
 *    has slid away. The sub-nav is a floating pill with no action of its own (ACA-2939, boards
 *    LandSubnavPillDark / LandSubnavPillLight; ui.md "Floating sub-nav pill (landing)", "The pill").
 *    (The hero's own button is the page's content, not a bar's, and is not counted.)
 * 4. One lime action in view (DH-0003; CTO, 1 Dec 2026, ACA-2940; ui.md "Floating sub-nav pill
 *    (landing)", "The header"): the header's Book a demo is the ghost button while the hero's primary
 *    action is on screen, the lime primary once it has scrolled out, and the ghost again on the way
 *    back up. Never the outline or the secondary.
 * Also: exactly one current topic, shown as the filled chip with the slanted mark (never a ring), and
 * a hovered topic never looks current.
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

/**
 * The bars' Book a demo on screen matches the header: one (the header's) while it shows, none while
 * it has slid away (the pill has no action of its own, ACA-2939).
 */
function barActionsFollowHeader(page: Page) {
  return Promise.all([headerShown(page), visibleBarActions(page)]).then(
    ([shown, seen]) => seen === (shown ? 1 : 0),
  );
}

/** The topics of this page (anchors), in order. */
async function topics(page: Page) {
  return page
    .locator('[data-pbar] .lk-pbar-topics a.lk-pbar-t[href^="#"]:not([href="#main"])')
    .evaluateAll((as) => as.map((a) => (a.getAttribute("href") ?? "").slice(1)).filter(Boolean));
}

/**
 * The topics lit on screen: the bar's links on its one visible line, the More button (it is lit
 * when the current topic has folded under it) and an open menu's items. A link folded onto the
 * bar's hidden second line is offered under More, so it does not count on its own.
 */
function currentCount(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector("[data-pbar]");
    if (!bar) return 0;
    const lit = (el: Element) => {
      const v = el.getAttribute("aria-current");
      return v !== null && v !== "false";
    };
    const list = bar.querySelector<HTMLElement>(".lk-pbar-topics");
    const firstTop = (list?.firstElementChild as HTMLElement | null)?.offsetTop ?? 0;
    let n = 0;
    for (const a of bar.querySelectorAll(".lk-pbar-topics .lk-pbar-t")) {
      const li = a.closest("li") as HTMLElement | null;
      if (lit(a) && a.getClientRects().length && (li?.offsetTop ?? 0) <= firstTop) n++;
    }
    const more = bar.querySelector(".lk-pbar-more-wrap:not(.is-empty) > button");
    if (more && lit(more)) n++;
    for (const m of bar.querySelectorAll(".lk-pbar-menu:not([hidden]) .lk-pbar-mi"))
      if (lit(m)) n++;
    return n;
  });
}

/** Press a topic as a visitor does: in the bar, or under More where it has folded. */
async function press(page: Page, id: string) {
  const folded = page.locator(`[data-pbar] .lk-pbar-more-wrap a[href="#${id}"]`);
  if (await folded.count()) {
    await page.locator("[data-pbar] .lk-pbar-more-wrap > button").click();
    await folded.click();
    return;
  }
  await page.locator(`[data-pbar] .lk-pbar-topics a[href="#${id}"]`).click();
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

          // At the top: the header shows with its Book a demo, the only one of the bars; the hero's
          // lime action is on screen, so the header's is the ghost button (ACA-2940).
          expect(await headerShown(page)).toBe(true);
          expect(await visibleBarActions(page)).toBe(1);
          const cta = page.locator(".lk-head-cta");
          await expect(cta).toHaveClass(/button--ghost/);
          await expect(cta).not.toHaveClass(/button--(primary|secondary|outline)/);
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
          // the header went and the pill has no action of its own, so no Book a demo of the bars is
          // on screen; one topic is current
          expect(await headerShown(page)).toBe(false);
          expect(await visibleBarActions(page)).toBe(0);
          expect(await currentCount(page)).toBe(1);
          // the hero's action has scrolled out, so the header's (out of view with it) is now the
          // brand's lime primary button (ACA-2940)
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
          expect(await visibleBarActions(page)).toBe(0);
          expect(await currentCount(page)).toBe(1);
          await expect(
            page
              .locator(`[data-pbar] :is(.lk-pbar-topics, .lk-pbar-more-wrap) a[href="#${earlier}"]`)
              .first(),
          ).toHaveAttribute("aria-current", "location");

          // A hovered topic never looks current: no tint, no lit edge, not the current one's colour.
          // Overview is always on the bar's visible line; the lit one is the topic or, folded, More.
          const hovered = page.locator('[data-pbar] .lk-pbar-topics a[href="#main"]');
          await hovered.hover();
          const look = (sel: string) =>
            page.evaluate((q) => {
              const bar = document.querySelector("[data-pbar]")!;
              const list = bar.querySelector<HTMLElement>(".lk-pbar-topics")!;
              const firstTop = (list.firstElementChild as HTMLElement).offsetTop;
              const el =
                q === "lit"
                  ? [
                      ...bar.querySelectorAll<HTMLElement>(
                        ".lk-pbar-topics .lk-pbar-t, .lk-pbar-more-wrap > button",
                      ),
                    ].find(
                      (e) =>
                        e.matches('[aria-current]:not([aria-current="false"])') &&
                        (e.closest(".lk-pbar-more-wrap") ||
                          (e.closest("li") as HTMLElement).offsetTop <= firstTop),
                    )!
                  : bar.querySelector<HTMLElement>(q)!;
              const cs = getComputedStyle(el);
              const mark = getComputedStyle(el, "::before").content;
              return {
                bg: cs.backgroundColor,
                ring: cs.boxShadow,
                weight: cs.fontWeight,
                mark: mark !== "none" && mark !== "normal",
              };
            }, sel);
          const [h, c] = [await look('.lk-pbar-topics a[href="#main"]'), await look("lit")];
          // the current topic is the pill's filled chip with the slanted mark at its start, never a
          // ring (ACA-2939, ui.md "The pill"); the hovered one is the row tint with neither
          expect(h.bg).not.toBe(c.bg);
          expect(h.ring).toBe("none");
          expect(c.ring).toBe("none");
          expect(h.mark).toBe(false);
          expect(c.mark).toBe(true);
          expect(Number(h.weight)).toBeLessThan(Number(c.weight));
          expect(await currentCount(page)).toBe(1);
          await page.mouse.move(2, 450);

          // (3) A real scroll up in the middle of the page brings the header back (ACA-2449: 10 px of
          // upward travel, wherever the page is): exactly one Book a demo, the header's, and one
          // current topic.
          const before = await page.evaluate(() => window.scrollY);
          for (let i = 0; i < 3; i++) {
            await page.mouse.wheel(0, -160);
            await page.waitForTimeout(120);
          }
          await page.waitForTimeout(600);
          const after = await page.evaluate(() => window.scrollY);
          // still in the middle of the page, well below the hero
          expect(after).toBeLessThan(before - 10);
          expect(after).toBeGreaterThan(200);
          expect(await headerShown(page)).toBe(true);
          await expect.poll(() => visibleBarActions(page), { timeout: 3000 }).toBe(1);
          expect(
            await page.evaluate(() => {
              const head = document.querySelector(".lk-head-cta");
              if (!head) return false;
              const r = head.getBoundingClientRect();
              return getComputedStyle(head).visibility === "visible" && r.bottom > 1;
            }),
          ).toBe(true);
          expect(await currentCount(page)).toBe(1);

          // Scrolled up to the top of the page, the header stays with the one Book a demo, and with
          // the hero's lime action back on screen the header's is the ghost again (ACA-2940).
          while ((await page.evaluate(() => window.scrollY)) > 0) {
            await page.mouse.wheel(0, -900);
            await page.waitForTimeout(80);
          }
          await page.waitForTimeout(600);
          expect(await headerShown(page)).toBe(true);
          expect(await visibleBarActions(page)).toBe(1);
          await expect(cta).toHaveClass(/button--ghost/);
          expect(await currentCount(page)).toBe(1);

          // And on the way down again: never two at any frame of the scroll, and once the page has
          // come to rest the header's one while it shows, none while it has slid away.
          for (const y of [60, 400, 1200, 2400]) {
            const most = page.evaluate(
              () =>
                new Promise<number>((done) => {
                  let max = 0;
                  let frames = 0;
                  const head = document.querySelector(".lk-head-cta");
                  const bar = document.querySelector("[data-pbar] .lk-pbar-cta a");
                  const on = (el: Element | null) => {
                    if (!el || getComputedStyle(el).visibility !== "visible") return 0;
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.bottom > 1 && r.top < window.innerHeight - 1 ? 1 : 0;
                  };
                  const tick = () => {
                    max = Math.max(max, on(head) + on(bar));
                    if (++frames < 60) requestAnimationFrame(tick);
                    else done(max);
                  };
                  requestAnimationFrame(tick);
                }),
            );
            await page.mouse.wheel(0, y - (await page.evaluate(() => window.scrollY)));
            expect(await most, `while scrolling to ${y} px`).toBeLessThanOrEqual(1);
            await expect
              .poll(() => barActionsFollowHeader(page), { message: `at ${y} px`, timeout: 3000 })
              .toBe(true);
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
    // the pill has no action of its own (ACA-2939): no Book a demo of the bars while the header is away
    expect(await visibleBarActions(page)).toBe(0);
  });
});
