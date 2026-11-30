import { expect, test, type Page } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * Coach Studio's hero, "One board, built in layers" (apps/academorix/landing/src/components/land/sections/coach-studio,
 * `kit/scroll-scrub.ts`, styles/land/coach-studio.css "scroll scrub"). Owner, 16 Nov: the layers are
 * driven by the scroll. The stage is pinned under the product bar; at the start the board is one
 * combined flat board, then it tilts and layers 02 to 07 lift apart in order (layer 01, the surface,
 * stays), each label arriving as its layer settles; scrolling back closes them. Picking a sport swaps
 * the surface without moving the scroll. Reduced motion: no pin, the finished stack with every label.
 */

const PATH = "/product/coach-studio";

/** The picked sport's stack, drawn for this width (desktop or phone): its seven planes. */
const planes = (page: Page) => page.locator(".csl-pane:not([hidden]) .csl-drive:visible .csl-pl");

/** How far layer `n` (1 to 7; default the AI drafts, 07) stands above the court surface (01), in pixels. */
async function lift(page: Page, n = 7): Promise<number> {
  const all = planes(page);
  const first = await all.first().boundingBox();
  const up = await all.nth(n - 1).boundingBox();
  if (!first || !up) throw new Error("the stack is not drawn");
  return first.y + first.height / 2 - (up.y + up.height / 2);
}

/** The scrub number `--sp` the page writes on the track (0 at the start of the pin, 1 at its end). */
const progress = (page: Page) =>
  page
    .locator(".csl-scrub")
    .evaluate((el) => parseFloat(el.style.getPropertyValue("--sp") || "NaN"));

/** Scrolls so the pin has travelled `f` (0 to 1) of its run, and waits for the page to follow. */
async function scrubTo(page: Page, f: number) {
  await page.locator(".csl-scrub").evaluate((el, fInner) => {
    const pin = el.querySelector<HTMLElement>("[data-scrub-pin]")!;
    const stick = parseFloat(getComputedStyle(pin).top) || 0;
    const run = (el as HTMLElement).offsetHeight - pin.offsetHeight;
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - stick + run * fInner);
  }, f);
  await expect.poll(() => progress(page), { timeout: 5000 }).toBeCloseTo(f, 1);
  // the transforms are CSS: let the frame after the property land
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

async function open(page: Page, path = PATH) {
  await openLanding(page, path);
  await declineConsent(page);
  // the scroll script marks the track once the page has hydrated (never under reduced motion)
  await expect(page.locator(".csl-scrub")).toHaveAttribute("data-scrub", "");
}

test.describe("scrolling the hero's layers", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("combined at the start, partly apart mid-scroll, fully apart past the pin", async ({
    page,
  }) => {
    await open(page);
    await scrubTo(page, 0);
    expect(Math.abs(await lift(page))).toBeLessThan(4);

    // mid-scroll: the lower layers are up, the top ones have not started
    await scrubTo(page, 0.5);
    expect(await lift(page, 3)).toBeGreaterThan(30);
    expect(Math.abs(await lift(page, 7))).toBeLessThan(4);

    await scrubTo(page, 1);
    expect(await lift(page, 7)).toBeGreaterThan(150);
    expect(await lift(page, 3)).toBeGreaterThan(60);
  });

  test("the court surface never moves once the board has tilted; scrolling back closes the layers", async ({
    page,
  }) => {
    await open(page);
    await scrubTo(page, 0.5);
    const surface = planes(page).first();
    const at = await surface.boundingBox();
    await scrubTo(page, 1);
    const end = await surface.boundingBox();
    expect(Math.abs(end!.x - at!.x)).toBeLessThan(1);
    expect(Math.abs(end!.y - at!.y)).toBeLessThan(1);
    expect(Math.abs(end!.width - at!.width)).toBeLessThan(1);

    await scrubTo(page, 0);
    expect(Math.abs(await lift(page))).toBeLessThan(4);
  });

  test("layers rise in order and each label arrives as its layer settles", async ({ page }) => {
    await open(page);
    const labels = page.locator(".csl-pane:not([hidden]) .csl-drive:visible .csl-lab");
    const opacities = () =>
      labels.evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).opacity)));
    await expect(labels).toHaveCount(7);

    await scrubTo(page, 0);
    expect((await opacities()).every((o) => o === 0)).toBe(true);

    await scrubTo(page, 0.5);
    const mid = await opacities();
    // 01 is in, 07 has not started; none comes in before the one under it
    expect(mid[0]).toBe(1);
    expect(mid[6]).toBe(0);
    for (let i = 1; i < mid.length; i++) expect(mid[i]!).toBeLessThanOrEqual(mid[i - 1]!);

    await scrubTo(page, 1);
    expect((await opacities()).every((o) => o === 1)).toBe(true);
  });

  test("the stage is pinned under the product bar while it plays, then lets go", async ({
    page,
  }) => {
    await open(page);
    const pin = page.locator(".csl-scrub-pin");
    await expect(pin).toHaveCSS("position", "sticky");
    await scrubTo(page, 0.5);
    const stick = await pin.evaluate((el) => parseFloat(getComputedStyle(el).top));
    const held = await pin.boundingBox();
    expect(Math.abs(held!.y - stick)).toBeLessThan(2);

    // past the run the pin travels up with the page
    await page.mouse.wheel(0, 1400);
    await expect.poll(async () => (await pin.boundingBox())!.y).toBeLessThan(stick - 100);
  });

  test("picking a sport swaps the surface and keeps the scroll position and the progress", async ({
    page,
  }) => {
    await open(page);
    await scrubTo(page, 0.5);
    const y = await page.evaluate(() => window.scrollY);
    const sp = await progress(page);
    const liftBefore = await lift(page, 3);

    await page.getByRole("tab", { name: "Volleyball" }).click();
    await expect(page.getByRole("tab", { name: "Volleyball" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(2);
    expect(Math.abs((await progress(page)) - sp)).toBeLessThan(0.02);
    // the new surface is drawn with the same layers apart
    expect(await planes(page).count()).toBe(7);
    expect(Math.abs((await lift(page, 3)) - liftBefore)).toBeLessThan(liftBefore * 0.3);
  });
});

test.describe("the hero on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("pins with a shorter travel, combined then apart, and the legend stays in the page", async ({
    page,
  }) => {
    await open(page);
    const track = await page.locator(".csl-scrub").evaluate((el) => ({
      run:
        (el as HTMLElement).offsetHeight -
        (el.querySelector("[data-scrub-pin]") as HTMLElement).offsetHeight,
    }));
    // shorter than the desktop's 130 % of the window
    expect(track.run).toBeLessThan(844 * 0.9);
    await scrubTo(page, 0);
    expect(Math.abs(await lift(page))).toBeLessThan(4);
    await scrubTo(page, 1);
    expect(await lift(page)).toBeGreaterThan(80);
    // the numbered list of the layers is plain text in the page whatever the scroll
    await expect(page.locator(".csl-rest:not([hidden]) .csl-legend")).toBeVisible();
  });
});

test.describe("reduced motion", () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

  test("shows the separated stack with every label, and no pin", async ({ page }) => {
    await openLanding(page, PATH);
    await declineConsent(page);
    await expect(page.locator(".csl-scrub")).not.toHaveAttribute("data-scrub", "");
    await expect(page.locator(".csl-scrub-pin")).toHaveCSS("position", "static");
    expect(await lift(page)).toBeGreaterThan(150);
    const labels = page.locator(".csl-pane:not([hidden]) .csl-drive:visible .csl-lab");
    await expect(labels).toHaveCount(7);
    for (const o of await labels.evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity)))
      expect(o).toBe("1");
    // the track is not stretched: it is as tall as the pinned part
    const grown = await page
      .locator(".csl-scrub")
      .evaluate(
        (el) =>
          (el as HTMLElement).offsetHeight -
          (el.querySelector("[data-scrub-pin]") as HTMLElement).offsetHeight,
      );
    expect(grown).toBeLessThan(2);
  });
});

test.describe("Arabic", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("is right to left, the sport chips run from the right, and the layers scroll the same", async ({
    page,
  }) => {
    await open(page, `/ar${PATH}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const chips = page.locator(".csl-switch [role=tab]");
    const first = await chips.first().boundingBox();
    const last = await chips.last().boundingBox();
    expect(first!.x).toBeGreaterThan(last!.x);
    await scrubTo(page, 0);
    expect(Math.abs(await lift(page))).toBeLessThan(4);
    await scrubTo(page, 1);
    expect(await lift(page)).toBeGreaterThan(150);
  });

  test("the callouts stand at the left, text right-aligned with the number at the stack; the art is not mirrored", async ({
    page,
  }) => {
    await open(page, `/ar${PATH}`);
    await scrubTo(page, 1);
    const stage = page.locator(".csl-pane:not([hidden]) .csl-hero-desk .csl-stage");
    const box = (await stage.boundingBox())!;
    const surface = (await planes(page).first().boundingBox())!;
    const labels = page.locator(".csl-pane:not([hidden]) .csl-hero-desk .csl-lab");
    await expect(labels).toHaveCount(7);
    for (let i = 0; i < 7; i++) {
      const lab = (await labels.nth(i).boundingBox())!;
      // the column is in the stage's left half, left of the stack
      expect(lab.x + lab.width).toBeLessThan(surface.x + 4);
      expect(lab.x).toBeLessThan(box.x + box.width / 2);
      // number nearest the stack (to the right of its text), words right-aligned
      const n = (await labels.nth(i).locator(".csl-n").boundingBox())!;
      const t = (await labels.nth(i).locator(".csl-t").boundingBox())!;
      expect(n.x).toBeGreaterThan(t.x);
      await expect(labels.nth(i).locator("span").first()).toHaveAttribute("dir", "rtl");
    }
    // the drawing keeps its own direction: the stage stays ltr and its scene is turned, not flipped
    await expect(stage).toHaveAttribute("dir", "ltr");
    const yaw = await page
      .locator(".csl-pane:not([hidden]) .csl-hero-desk .csl-iso")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--rz"));
    expect(parseFloat(yaw)).toBeGreaterThan(0);
    // the English page keeps the callouts at the right
    await page.goto(PATH);
    await expect(page.locator(".csl-scrub")).toHaveAttribute("data-scrub", "");
    await scrubTo(page, 1);
    const en = (await page
      .locator(".csl-pane:not([hidden]) .csl-hero-desk .csl-lab")
      .first()
      .boundingBox())!;
    const enSurface = (await planes(page).first().boundingBox())!;
    expect(en.x).toBeGreaterThan(enSurface.x + enSurface.width - 4);
  });

  test.describe("phone", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("the numbers stand at the end side of the stack and the legend follows the direction", async ({
      page,
    }) => {
      await open(page, `/ar${PATH}`);
      await scrubTo(page, 1);
      const surface = (await planes(page).first().boundingBox())!;
      const num = (await page
        .locator(".csl-pane:not([hidden]) .csl-hero-phone .csl-num")
        .first()
        .boundingBox())!;
      expect(num.x).toBeGreaterThan(surface.x + surface.width / 2);
      const li = page.locator(".csl-rest:not([hidden]) .csl-legend li").first();
      const n = (await li.locator(".csl-n").boundingBox())!;
      const t = (await li.locator(".csl-t").boundingBox())!;
      expect(n.x).toBeGreaterThan(t.x);
    });
  });
});

test.describe("first paint", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the server draws the combined board; nothing snaps when the page hydrates", async ({
    page,
  }) => {
    await page.goto(PATH, { waitUntil: "domcontentloaded" });
    const stage = page.locator(".csl-pane:not([hidden]) .csl-hero-desk .csl-stage");
    await stage.waitFor();
    const before = {
      lift: await lift(page),
      box: await planes(page).first().boundingBox(),
      track: await page.locator(".csl-scrub").boundingBox(),
    };
    expect(Math.abs(before.lift)).toBeLessThan(4);
    await expect(page.locator(".csl-scrub")).toHaveAttribute("data-scrub", "");
    await page.waitForLoadState("networkidle");
    const after = {
      lift: await lift(page),
      box: await planes(page).first().boundingBox(),
      track: await page.locator(".csl-scrub").boundingBox(),
    };
    expect(Math.abs(after.lift)).toBeLessThan(4);
    // same boxes before and after: no layout shift
    expect(Math.abs(after.box!.x - before.box!.x)).toBeLessThan(1);
    expect(Math.abs(after.box!.y - before.box!.y)).toBeLessThan(1);
    expect(Math.abs(after.track!.height - before.track!.height)).toBeLessThan(1);
  });
});

test.describe("without scripting", () => {
  test.use({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });

  test("shows the finished stack apart, every label in place, no pin", async ({ page }) => {
    await page.goto(PATH);
    await page.locator(".csl-scrub").waitFor();
    expect(await lift(page)).toBeGreaterThan(150);
    const labels = page.locator(".csl-pane:not([hidden]) .csl-drive:visible .csl-lab");
    await expect(labels).toHaveCount(7);
    for (const o of await labels.evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity)))
      expect(o).toBe("1");
    await expect(page.locator(".csl-scrub-pin")).toHaveCSS("position", "static");
  });
});
