import { expect, test, type Locator, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../support/dev-session";
import { API_URL } from "../support/live/env";
import { staff } from "../support/live/personas";
import { declineConsent } from "../support/live/ui";
import { publishDocument } from "../support/sites-revamp/editor-api";
import {
  ELITE,
  canDevSignIn,
  editorOf,
  eliteDraft,
  eliteOwner,
  expectDraft,
  expectSaved,
  openElite,
  resetElite,
  sectionsOf,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 6: the editor reached three other ways. By keyboard only (Tab, Enter,
 * typing, Ctrl+Enter: no pointer) from a section's field to a published site; at 390 px (a phone:
 * sheets, an edit, Publish in the top bar, no sideways scroll); and in Arabic (right to left: the
 * panels swap sides, the toolbar mirrors).
 */

let liveAtStart: unknown = null;

/** Press Tab until the focused element matches; fails after `max` presses. */
async function tabTo(
  page: Page,
  match: (el: Element) => boolean,
  label: string,
  max = 120,
): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const hit = await page.evaluate((src) => {
      const fn = new Function("el", `return (${src})(el)`) as (el: Element) => boolean;
      return !!document.activeElement && fn(document.activeElement);
    }, match.toString());
    if (hit) return;
  }
  throw new Error(`Tab never reached ${label} in ${max} presses`);
}

test.describe("editor matrix: keyboard, phone, Arabic", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeAll(async () => {
    await resetElite();
    liveAtStart = (await eliteDraft()).published;
  });
  test.afterAll(async () => {
    if (!liveAtStart) return;
    const s = await eliteOwner();
    try {
      await publishDocument(s, liveAtStart);
    } finally {
      await s.dispose();
    }
    await resetElite();
  });
  test.beforeEach(async () => {
    await resetElite();
  });

  test("keyboard only: select a section, change its title, publish", async ({ page }) => {
    test.setTimeout(300_000);
    const stamp = `Keys only ${Date.now().toString(36)}`;
    const editor = await openElite(page);
    // From the editor's start, Tab to the Hero row and press Enter: its fields open in the aside.
    await editor.getByRole("button", { name: "Close the editor. Your draft is kept" }).focus();
    await tabTo(
      page,
      (el) =>
        el.tagName === "BUTTON" &&
        (el.textContent ?? "").trim().startsWith("Hero") &&
        !!el.closest("[data-section-row]"),
      "the Hero row",
    );
    await page.keyboard.press("Enter");
    const title = editor.getByRole("textbox", { name: /^Title/ });
    await expect(title).toBeVisible();
    await tabTo(
      page,
      (el) =>
        el.getAttribute("aria-label") === null &&
        (el as HTMLInputElement).type === "text" &&
        ((el as HTMLInputElement).labels?.[0]?.textContent ?? "").trim().startsWith("Title"),
      "the Title field",
    );
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(stamp);
    await expectSaved(editor);
    await expectDraft(
      (v) => JSON.stringify(sectionsOf(v)),
      (s) => s.includes(stamp),
      "the typed title is in the backend draft",
    );
    // Tab to Publish and press Enter; the dialog takes focus; Ctrl+Enter publishes.
    await tabTo(
      page,
      (el) => el.tagName === "BUTTON" && (el.textContent ?? "").trim() === "Publish",
      "the Publish button",
    );
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
    await expect(dialog).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            !!document.activeElement?.closest(
              '[role="dialog"]:not([data-testid="website-editor"])',
            ),
        ),
      )
      .toBe(true);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByText("Website published").first()).toBeVisible({ timeout: 90_000 });
    await expectDraft(
      (v) => JSON.stringify(v.published),
      (s) => s.includes(stamp),
      "the published copy holds the typed title",
    );
  });

  test("a phone (390 px): the list is a sheet, an edit saves, Publish is in the bar, nothing scrolls sideways", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    page.setDefaultTimeout(20_000);
    await devConsoleSignIn(page, {
      apiUrl: API_URL,
      email: staff.owner.email,
      academy: ELITE,
      next: "/website",
    });
    await declineConsent(page);
    const editor = editorOf(page);
    await expect(editor).toBeVisible({ timeout: 120_000 });
    await expect(editor.getByRole("toolbar", { name: "Editor toolbar" })).toBeVisible();
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await editor.getByRole("button", { name: "Show pages and sections" }).click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Pages and sections" }).last();
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: /^Hero/ }).click();
    const title = page.getByRole("textbox", { name: /^Title/ });
    await expect(title).toBeVisible();
    await title.fill("Phone edit");
    await expectDraft(
      (v) => JSON.stringify(sectionsOf(v)),
      (s) => s.includes("Phone edit"),
      "the phone edit reached the backend draft",
    );
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath("phone-edit.png") });
    // Publish sits in the top bar at this width; its dialog fits the screen.
    await page.keyboard.press("Escape");
    const publish = editor.getByRole("button", { name: /^Publish/ }).first();
    await expect(publish).toBeVisible();
    await publish.click();
    const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath("phone-publish.png") });
  });

  // Reading the console in Arabic uploads the choice to the member's user settings
  // (`appearance.locale`), and every later browser of that member would open in Arabic: put it back.
  test.afterEach(async (_fixtures, info) => {
    if (!/Arabic/.test(info.title)) return;
    const s = await eliteOwner();
    try {
      await s.send("PUT", "/settings/values", {
        scope: "user",
        key: "appearance.locale",
        value: "en",
      });
    } finally {
      await s.dispose();
    }
  });

  test("Arabic: the editor reads right to left and the panels swap sides", async ({
    page,
    context,
  }) => {
    test.setTimeout(300_000);
    await context.addInitScript(() => {
      try {
        localStorage.setItem("academorix.console.locale", "ar");
      } catch {
        /* blocked storage: the test then fails on dir below, which is the honest answer */
      }
    });
    // The editor's own words are Arabic here: wait by its test id, not by an English button name.
    await page.setViewportSize({ width: 1440, height: 900 });
    page.setDefaultTimeout(20_000);
    await devConsoleSignIn(page, {
      apiUrl: API_URL,
      email: staff.owner.email,
      academy: ELITE,
      next: "/website",
    });
    await declineConsent(page);
    const editor: Locator = editorOf(page);
    await expect(editor).toBeVisible({ timeout: 120_000 });
    await expect(editor.locator("[inert].opacity-50")).toHaveCount(0, { timeout: 90_000 });
    await expect(page.locator('[data-section-row="hero"]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", /^ar/);
    const toolbar = editor.getByRole("toolbar").first();
    await expect(toolbar).toBeVisible();
    const start = page.locator('[data-panel="start"]');
    await expect(start).toBeVisible();
    // The pages panel sits at the right edge, the preview canvas to its left.
    const startBox = (await start.boundingBox())!;
    const canvasBox = (await page.locator('[data-testid="website-canvas"]').boundingBox())!;
    expect(startBox.x).toBeGreaterThan(canvasBox.x);
    // Selecting a section opens the settings panel at the left edge (the end side in Arabic).
    await editor.locator('[data-section-row="hero"]').click();
    await expect
      .poll(async () => (await page.locator('[data-panel="end"]').boundingBox())?.width ?? 0)
      .toBeGreaterThan(300);
    const endBox = (await page.locator('[data-panel="end"]').boundingBox())!;
    expect(endBox.x).toBeLessThan(canvasBox.x + 1);
    await page.screenshot({ path: test.info().outputPath("arabic-editor.png") });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
});
