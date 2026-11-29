import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../support/dev-session";
import { API_URL, CONSOLE_URL } from "../support/live/env";
import { declineConsent } from "../support/live/ui";
import {
  ADMIN,
  ELITE,
  canDevSignIn,
  editorOf,
  eliteDraft,
  expectDraft,
  expectSaved,
  openElite,
  resetElite,
  sectionRow,
  sectionsOf,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 5: two members edit Elite's draft together. The owner (Reem Aziz) and
 * the academy admin (Farah Al Nuaimi, a second seeded Elite member who may edit the website) each
 * open the editor in their own browser context. Checked: the presence marker names the other, an
 * edit in one section by one member and an edit in another section by the other both end up in the
 * shared draft and in the backend's, and a publish started on a draft someone else changed meanwhile
 * is refused in plain words and publishes nothing.
 */

async function openAsAdmin(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await devConsoleSignIn(page, { apiUrl: API_URL, email: ADMIN, academy: ELITE, next: "/website" });
  await declineConsent(page);
  const editor = editorOf(page);
  await expect(editor).toBeVisible({ timeout: 120_000 });
  await expect(editor.getByRole("button", { name: "Add section" })).toBeVisible({
    timeout: 60_000,
  });
  return page;
}

test.describe("editor matrix: two members at once", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeEach(async () => {
    await resetElite();
  });

  test("presence, edits that merge, and a conflicting publish refused plainly", async ({
    page,
    browser,
  }) => {
    test.setTimeout(360_000);
    const ownerEditor = await openElite(page);
    const adminContext = await browser.newContext({
      baseURL: CONSOLE_URL,
      viewport: { width: 1440, height: 900 },
    });
    try {
      const adminPage = await openAsAdmin(adminContext);
      const adminEditor = editorOf(adminPage);

      // Presence: each sees the other is editing once the other has something selected.
      await sectionRow(adminEditor, "Features").click();
      await expect(ownerEditor.getByText(/is editing|are editing|Farah/i).first()).toBeVisible({
        timeout: 45_000,
      });
      await page.screenshot({ path: test.info().outputPath("presence-owner.png") });
      await sectionRow(ownerEditor, "Hero").click();
      await expect(adminEditor.getByText(/is editing|are editing|Reem/i).first()).toBeVisible({
        timeout: 45_000,
      });

      // Edits in two sections merge: the owner writes the Hero title, the admin the Features title.
      const heroTitle = ownerEditor.getByRole("textbox", { name: /^Title/ });
      await heroTitle.fill("Owner wrote this");
      await sectionRow(adminEditor, "Features").click();
      const featuresTitle = adminEditor.getByRole("textbox", { name: /^Title/ });
      await featuresTitle.fill("Admin wrote this");
      await expectSaved(ownerEditor);
      await expectSaved(adminEditor);
      // Each member's screen shows the other's words, and so does the backend's draft.
      await expect
        .poll(
          async () => {
            await sectionRow(ownerEditor, "Features").click();
            return ownerEditor.getByRole("textbox", { name: /^Title/ }).inputValue();
          },
          { timeout: 45_000 },
        )
        .toBe("Admin wrote this");
      await sectionRow(adminEditor, "Hero").click();
      await expect(adminEditor.getByRole("textbox", { name: /^Title/ })).toHaveValue(
        "Owner wrote this",
        { timeout: 45_000 },
      );
      await expectDraft(
        (v) => JSON.stringify(sectionsOf(v)),
        (s) => s.includes("Owner wrote this") && s.includes("Admin wrote this"),
        "both members' words are in the backend draft",
      );

      // A conflicting publish: the owner opens Publish and reads the summary, the admin changes the
      // draft meanwhile, and the owner's Publish is refused in plain words. Nothing goes live.
      const liveBefore = (await eliteDraft()).published;
      await ownerEditor.getByRole("button", { name: "Publish", exact: true }).click();
      const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
      await expect(dialog).toBeVisible();
      await sectionRow(adminEditor, "Features").click();
      await adminEditor.getByRole("textbox", { name: /^Title/ }).fill("Admin changed it again");
      await expectSaved(adminEditor);
      await expectDraft(
        (v) => JSON.stringify(sectionsOf(v)),
        (s) => s.includes("Admin changed it again"),
        "the second change is saved",
      );
      await dialog.getByRole("button", { name: /^Publish/ }).click();
      const sentence = page.getByText(/Someone's changes were saved while you published/);
      await expect(sentence.first()).toBeVisible({ timeout: 60_000 });
      await page.screenshot({ path: test.info().outputPath("conflict-owner.png") });
      // A refused publish leaves the live site as it was.
      expect(JSON.stringify((await eliteDraft()).published)).toBe(JSON.stringify(liveBefore));
    } finally {
      await adminContext.close();
    }
  });
});
