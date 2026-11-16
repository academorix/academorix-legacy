import { expect, test } from "@playwright/test";

import {
  canDevSignIn,
  ensurePrivacyPolicy,
  openWebsiteEditor,
} from "../support/sites-revamp/console";
import { EDIT_ACADEMY, EDIT_SITE } from "../support/sites-revamp/env";

/*
 * Sites revamp, journey 4: the owner (reem@elite.academy, signed in password-less through the local
 * dev session) edits the Hero title in the Website editor, publishes, and sees the new words on the
 * academy's public site.
 *
 * Publishes to E2E_EDIT_ACADEMY (default Ace Tennis Club). The editor's own save and publish are
 * used; nothing is written any other way. When the draft has a Beta language nobody confirmed, the
 * editor opens the Beta question after Publish is refused and publishes again on yes (answered here). The Hero title is stamped for the run and put back (and
 * published again) at the end, so the seeded demo site keeps its words.
 */

test.describe("edit a section and publish", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a new Hero title goes live on the site", async ({ page }) => {
    test.setTimeout(240_000);
    const stamp = `Open court ${Date.now().toString(36)}`;
    await openWebsiteEditor(page, EDIT_ACADEMY);
    const editor = page.getByTestId("website-editor");
    await ensurePrivacyPolicy(page);

    // Pick the Hero in the section list; its fields open on the right.
    await editor.getByRole("button", { name: /^Hero/ }).click();
    const title = editor.getByRole("textbox", { name: /^Title/ });
    await expect(title).toBeVisible();
    const original = await title.inputValue();
    await title.fill(stamp);
    // Saved as you type: wait for the "Saved" mark before publishing.
    await expect(editor.getByText("Saved", { exact: true })).toBeVisible({ timeout: 30_000 });

    const publish = async () => {
      await editor.getByRole("button", { name: "Publish", exact: true }).click();
      const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(/(New|Changed) (page|section)/);
      await dialog.getByRole("button", { name: /^Publish/ }).click();
      // A site with Beta languages nobody confirmed is refused by the server; the editor then asks
      // the Beta question ("Turn on Hindi and Urdu?") and publishes again on yes. The answer is
      // recorded on the draft, so the second publish of the run does not ask again.
      const beta = page.getByRole("dialog", { name: /^Turn on / });
      const published = page.getByText("Website published").first();
      await expect(beta.or(published)).toBeVisible({ timeout: 60_000 });
      if (await beta.isVisible()) await beta.getByRole("button", { name: /^Turn on / }).click();
      await expect(dialog).toBeHidden({ timeout: 60_000 });
      await expect(published).toBeVisible({ timeout: 60_000 });
    };
    await publish();

    // The public site shows the same words (the dev site reads the backend's published copy).
    await expect
      .poll(
        async () => {
          const res = await fetch(`${EDIT_SITE}/`, { headers: { "cache-control": "no-cache" } });
          return res.ok ? (await res.text()).includes(stamp) : `HTTP ${res.status}`;
        },
        { timeout: 60_000, intervals: [1_000, 2_000, 3_000] },
      )
      .toBe(true);
    const site = await page.context().newPage();
    try {
      await site.goto(`${EDIT_SITE}/`);
      await expect(site.getByRole("heading", { level: 1, name: stamp })).toBeVisible();
    } finally {
      await site.close();
    }

    // Put the seeded words back and publish them again.
    await expect(title).toBeVisible();
    await title.fill(original);
    await expect(editor.getByText("Saved", { exact: true })).toBeVisible({ timeout: 30_000 });
    await publish();
  });
});
