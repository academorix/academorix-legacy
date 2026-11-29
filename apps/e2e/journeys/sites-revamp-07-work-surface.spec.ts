import { expect, test, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../support/dev-session";
import { API_URL } from "../support/live/env";
import { staff } from "../support/live/personas";
import { declineConsent } from "../support/live/ui";
import { canDevSignIn, openWebsiteEditor } from "../support/sites-revamp/console";
import { PREVIEW_ACADEMY } from "../support/sites-revamp/env";

/*
 * Sites revamp, journey 7: the Website editor is a work surface (owner rule of 16 Nov 2026, version
 * 2, W1 to W12): a route of the console shell (the rail folds to icons, the breadcrumb and the views
 * are in the console's top bar, not in a frame of the editor's own), ONE 48 px toolbar with ONE Filter menu and no chip row, a sidebar docked at the
 * start and an aside docked at the end that PUSH the canvas (the canvas grows and shrinks, nothing
 * floats over it), each closing fully by its toggle and remembered, the canvas never under 640 px,
 * selecting a section opens its settings in the aside and Escape clears the selection, and phones
 * get the list and the settings as sheets. Nothing is saved or published.
 */

const width = async (page: Page, selector: string): Promise<number> =>
  page.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().width ?? -1, selector);

test.describe("the Website editor as a work surface", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");

  test("desktop: one toolbar, docked panels that push the canvas, remembered", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openWebsiteEditor(page, PREVIEW_ACADEMY);
    const editor = page.getByTestId("website-editor");

    // The editor is a page of the console, not a modal over it: no dialog, no scrim, the rail is
    // folded by itself (its button is in the top bar) and the console's top bar is on screen.
    await expect(page.locator('[data-slot="sheet-backdrop"]')).toHaveCount(0);
    await expect(editor).not.toHaveAttribute("aria-modal", "true");
    await expect(page.getByTestId("sidebar-toggle")).toBeVisible();

    // The console top bar says the place once (the breadcrumb "Website > Home"); the views are
    // one segmented control right after it. Both are outside the editor's own frame.
    await expect(page.getByTestId("header-breadcrumb")).toContainText("Website");
    await expect(page.getByRole("radiogroup", { name: "What to preview" })).toBeVisible();
    await expect(editor.getByRole("radiogroup", { name: "What to preview" })).toHaveCount(0);

    // ONE 48 px toolbar with ONE Filter menu, and no row of chips anywhere in the editor frame.
    const toolbar = editor.getByRole("toolbar", { name: "Editor toolbar" });
    expect((await toolbar.boundingBox())?.height).toBe(48);
    await expect(toolbar.getByRole("button", { name: /^Filter/ })).toHaveCount(1);
    await expect(
      editor.locator('[data-slot="tag-group"], [role="grid"][aria-label*="filter" i]'),
    ).toHaveCount(0);

    // The sidebar is open (320 px) and the aside is closed: the canvas has the rest.
    const rowWidth = await width(page, '[data-testid="website-canvas"]');
    expect(await width(page, '[data-panel="start"]')).toBe(320);
    expect(await width(page, '[data-panel="end"]')).toBe(0);

    // Selecting a section opens its settings in the aside (Details), docked: the canvas shrinks.
    await editor.getByRole("button", { name: /^Hero/ }).click();
    await expect(editor.getByRole("tab", { name: "Details", selected: true })).toBeVisible();
    await expect.poll(() => width(page, '[data-panel="end"]')).toBe(360);
    expect(await width(page, '[data-testid="website-canvas"]')).toBe(rowWidth - 360);
    await expect(editor.getByRole("textbox", { name: /^Title/ })).toBeVisible();

    // Escape clears the selection and the aside says nothing is selected.
    await page.keyboard.press("Escape");
    await expect(editor.getByText("Nothing selected")).toBeVisible();

    // Each panel closes fully with its own toggle (no strip) and the canvas takes the width.
    await editor.getByRole("button", { name: "Hide settings" }).click();
    await expect.poll(() => width(page, '[data-panel="end"]')).toBe(0);
    await editor.getByRole("button", { name: "Hide pages and sections" }).click();
    await expect.poll(() => width(page, '[data-panel="start"]')).toBe(0);
    await expect
      .poll(() => width(page, '[data-testid="website-canvas"]'))
      .toBeGreaterThan(rowWidth + 300);

    // The Assistant and the history are tabs of the aside, not drawers: the aside opens on them.
    await editor.getByRole("button", { name: "Show settings" }).click();
    await editor.getByRole("tab", { name: /History/ }).click();
    await expect(editor.getByTestId("website-history")).toBeVisible();
    await expect(page.locator('[data-slot="sheet-backdrop"]')).toHaveCount(0);

    // Remembered: the sidebar stays closed and the aside open after a reload.
    await page.reload();
    await expect(editor).toBeVisible({ timeout: 120_000 });
    await expect(editor.getByRole("button", { name: "Show pages and sections" })).toBeVisible({
      timeout: 120_000,
    });
    await expect(editor.getByRole("button", { name: "Hide settings" })).toBeVisible();
    expect(await width(page, '[data-panel="start"]')).toBe(0);
    // Put the panels back as found.
    await editor.getByRole("button", { name: "Show pages and sections" }).click();
    await editor.getByRole("button", { name: "Hide settings" }).click();
  });

  test("a narrower window keeps the canvas at 640 px or more: opening one panel closes the other", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1100, height: 800 });
    await openWebsiteEditor(page, PREVIEW_ACADEMY);
    const editor = page.getByTestId("website-editor");
    await editor.getByRole("button", { name: "Show settings" }).click();
    await expect.poll(() => width(page, '[data-panel="end"]')).toBe(360);
    expect(await width(page, '[data-panel="start"]')).toBe(0);
    expect(await width(page, '[data-testid="website-canvas"]')).toBeGreaterThanOrEqual(640);
    await editor.getByRole("button", { name: "Show pages and sections" }).click();
    await expect.poll(() => width(page, '[data-panel="end"]')).toBe(0);
    expect(await width(page, '[data-panel="start"]')).toBeGreaterThan(0);
    expect(await width(page, '[data-testid="website-canvas"]')).toBeGreaterThanOrEqual(640);
    // Resizing by keyboard: the start panel's separator, an arrow key moves it 16 px, within 280 to 420.
    const before = await width(page, '[data-panel="start"]');
    await editor.getByRole("separator", { name: "Resize the pages panel" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => width(page, '[data-panel="start"]')).toBe(before + 16);
  });

  test("a phone: the canvas is the whole screen; the list and the settings are sheets", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 390, height: 844 });
    // Not `openWebsiteEditor`: the "Add section" button it waits for lives in the list sheet here.
    await devConsoleSignIn(page, {
      apiUrl: API_URL,
      email: staff.owner.email,
      academy: PREVIEW_ACADEMY,
      next: "/website",
    });
    await declineConsent(page);
    const editor = page.getByTestId("website-editor");
    await expect(editor).toBeVisible({ timeout: 120_000 });
    await expect(editor.getByRole("toolbar", { name: "Editor toolbar" })).toBeVisible();
    expect(await width(page, '[data-testid="website-canvas"]')).toBe(390);
    await expect(page.locator("[data-panel]")).toHaveCount(0);
    await editor.getByRole("button", { name: "Show pages and sections" }).click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Pages and sections" }).last();
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: /^Hero/ }).click();
    // Choosing a section swaps the list sheet for its settings.
    await expect(page.getByRole("tab", { name: "Details", selected: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: /^Title/ })).toBeVisible();
  });
});
