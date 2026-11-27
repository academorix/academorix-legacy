import { expect, test } from "@playwright/test";

import { publishDocument, siteView } from "../support/sites-revamp/editor-api";
import {
  canDevSignIn,
  closeOverlays,
  eliteDraft,
  eliteOwner,
  expectDraft,
  openElite,
  resetElite,
  sectionRow,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 4: languages. The language chooser of the editor, adding a language
 * (the Beta question), removing one, and the Beta question again when a publish is refused because a
 * Beta language was never confirmed (Hindi and Urdu on Elite). Checked in the backend's draft too.
 */

const draftLocales = (v: Awaited<ReturnType<typeof eliteDraft>>) => v.draft.locales as string[];

let liveAtStart: unknown = null;

test.describe("editor matrix: languages", () => {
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

  test("the language chooser: Arabic shows Arabic words, English comes back", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    const chooser = editor.getByRole("group", { name: /Language you are editing/ });
    await chooser.click();
    const options = page.getByRole("option");
    for (const name of [/English/, /Arabic/, /Russian/, /Hindi/, /Urdu/])
      await expect(options.filter({ hasText: name }).first()).toBeVisible();
    await options
      .filter({ hasText: /Arabic/ })
      .first()
      .click();
    await expect(chooser).toContainText("العربية");
    await sectionRow(editor, "Hero").click();
    await expect(editor.getByRole("textbox", { name: /^Title/ })).toHaveValue(/[؀-ۿ]/, {
      timeout: 30_000,
    });
    await chooser.click();
    await page
      .getByRole("option")
      .filter({ hasText: /English/ })
      .first()
      .click();
    await expect(editor.getByRole("textbox", { name: /^Title/ })).toHaveValue(
      "Play more. Grow faster.",
      { timeout: 30_000 },
    );
  });

  test("add a language (the Beta question), then remove it", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await editor.getByRole("button", { name: "Settings", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: /Website settings/ });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Languages", exact: true }).click();
    await drawer.getByRole("button", { name: "Add a language" }).click();
    await page
      .getByRole("option", { name: /Bengali/ })
      .first()
      .click();
    // The first time a Beta language is turned on the one honest question is asked.
    const beta = page.getByRole("dialog", { name: "Turn on Bengali?" });
    await expect(beta).toBeVisible();
    await expect(beta).toContainText("Not yet read by a native reader");
    await beta.getByRole("button", { name: "Turn on Bengali" }).click();
    await expect(drawer.getByRole("switch", { name: /Bengali/ })).toBeChecked();
    await expectDraft(draftLocales, (l) => l.includes("bn"), "Bengali is a language of the draft");
    expect(((await eliteDraft()).draft.betaConfirmed as string[]).includes("bn")).toBe(true);
    // Remove it again.
    await drawer.getByRole("switch", { name: /Bengali/ }).click({ force: true });
    await expect(drawer.getByRole("switch", { name: /Bengali/ })).not.toBeChecked();
    await expectDraft(
      draftLocales,
      (l) => !l.includes("bn"),
      "Bengali is gone from the draft's languages",
    );
    await closeOverlays(page);
  });

  test("publish with an unconfirmed Beta language asks the Beta question, then goes live", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    // Take away the academy's confirmation of Hindi and Urdu (both are on): the server will refuse.
    const s = await eliteOwner();
    try {
      const view = await siteView(s);
      const draft = JSON.parse(JSON.stringify(view.published ?? view.draft));
      draft.betaConfirmed = [];
      const saved = await s.send("PUT", "/marketing/site/v2", { version: view.version, draft });
      expect(saved.status).toBeLessThan(300);
    } finally {
      await s.dispose();
    }
    const editor = await openElite(page);
    await editor.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /^Publish/ }).click();
    const beta = page.getByRole("dialog", { name: /^Turn on / });
    await expect(beta).toBeVisible({ timeout: 60_000 });
    await expect(beta).toContainText(/Hindi/);
    await expect(beta).toContainText(/Urdu/);
    await page.screenshot({ path: test.info().outputPath("beta-question.png") });
    await beta.getByRole("button", { name: /^Turn on / }).click();
    await expect(page.getByText("Website published").first()).toBeVisible({ timeout: 60_000 });
    expect(((await eliteDraft()).draft.betaConfirmed as string[]).sort()).toEqual(["hi", "ur"]);
  });
});
