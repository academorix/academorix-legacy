import { expect, test } from "@playwright/test";

import { solidPng } from "../support/sites-revamp/editor-png";
import {
  canDevSignIn,
  eliteDraft,
  eliteOwner,
  openElite,
  resetElite,
  sectionRow,
  sectionsOf,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 8: pictures. Choose one from the media library and upload a new one
 * (a small PNG made in memory, no person in it) into a section of Elite's draft. The description
 * (alt text) is required; the picture shows nobody and the editor records who said so. Checked in the
 * editor, in the backend's draft and in the picture service's list.
 */

test.describe("editor matrix: pictures", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeEach(async () => {
    await resetElite();
  });

  test("choose a picture from the media library; the description is required", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await sectionRow(editor, "Gallery").click();
    await editor
      .locator('[data-panel="end"]')
      .getByRole("button", { name: /^Add a picture/ })
      .first()
      .click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Media library" });
    await expect(drawer).toBeVisible();
    const library = drawer.getByRole("list", { name: "Media library" });
    await expect(library).toBeVisible({ timeout: 60_000 });
    await library.getByRole("button").first().click();
    // The chosen picture is shown, and the description is required before it can be used.
    await expect(drawer.getByText("From the media library")).toBeVisible();
    const alt = drawer.getByRole("textbox", { name: /^Describe the picture/ });
    await alt.fill("");
    const use = drawer.getByRole("button", { name: "Use this picture" });
    await expect(use).toBeDisabled();
    await alt.fill("Children warm up on a sunlit training pitch");
    const nobody = drawer.getByRole("radio", { name: /No people are shown/ });
    if (await nobody.isVisible()) {
      await nobody.click({ force: true });
      const confirm = drawer.getByRole("checkbox", { name: /I confirm no person is shown/ });
      if (await confirm.isVisible().catch(() => false)) await confirm.check();
    }
    await page.screenshot({ path: test.info().outputPath("library-before-use.png") });
    await expect(use).toBeEnabled();
    await use.click();
    await expect(drawer).toBeHidden({ timeout: 30_000 });
    await expect
      .poll(
        async () => {
          const v = await eliteDraft();
          return JSON.stringify(sectionsOf(v)).includes(
            "Children warm up on a sunlit training pitch",
          );
        },
        { timeout: 30_000, message: "the new description is in the backend draft" },
      )
      .toBe(true);
  });

  test("upload a new picture; it lands in the library and in the section", async ({ page }) => {
    test.setTimeout(300_000);
    const editor = await openElite(page);
    const s = await eliteOwner();
    let countBefore = 0;
    try {
      countBefore = (
        (await s.get<{ pictures?: unknown[] }>("/marketing/site/v2/images")).pictures ?? []
      ).length;
    } finally {
      await s.dispose();
    }
    await sectionRow(editor, "Gallery").click();
    await editor
      .locator('[data-panel="end"]')
      .getByRole("button", { name: /^Add a picture/ })
      .first()
      .click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Media library" });
    await expect(drawer).toBeVisible();
    await drawer
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "matrix-upload.png",
        mimeType: "image/png",
        buffer: solidPng(1280, 720),
      });
    await expect(drawer.getByText("matrix-upload.png")).toBeVisible({ timeout: 30_000 });
    const alt = drawer.getByRole("textbox", { name: /^Describe the picture/ });
    const use = drawer.getByRole("button", { name: "Use this picture" });
    await expect(use).toBeDisabled();
    await alt.fill("A plain green card used to test uploads");
    await drawer.getByRole("radio", { name: /No people are shown/ }).click({ force: true });
    const confirm = drawer.getByRole("checkbox", { name: /I confirm no person is shown/ });
    if (await confirm.isVisible().catch(() => false)) await confirm.check();
    await expect(use).toBeEnabled();
    await use.click();
    await expect(drawer).toBeHidden({ timeout: 90_000 });
    const s2 = await eliteOwner();
    try {
      await expect
        .poll(
          async () =>
            ((await s2.get<{ pictures?: unknown[] }>("/marketing/site/v2/images")).pictures ?? [])
              .length,
          { timeout: 60_000, message: "the upload is in the picture service's list" },
        )
        .toBeGreaterThan(countBefore);
    } finally {
      await s2.dispose();
    }
    await expect
      .poll(
        async () =>
          JSON.stringify(sectionsOf(await eliteDraft())).includes(
            "A plain green card used to test uploads",
          ),
        { timeout: 30_000 },
      )
      .toBe(true);
  });
});
