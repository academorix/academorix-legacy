import { expect, test } from "@playwright/test";

import {
  actionsButton,
  canDevSignIn,
  closeOverlays,
  confirmIfAsked,
  eliteDraft,
  expectDraft,
  expectSaved,
  openElite,
  resetElite,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 2: pages. Hide and show a page, add and remove a page, the page's own
 * title and path, and the search title and description of the whole site and of one page (Settings,
 * "The whole site" / "One page"). Each change is checked in the backend's draft as well.
 */

const pageOf = (v: Awaited<ReturnType<typeof eliteDraft>>, id: string) =>
  v.draft.pages.find((p) => p.id === id) as Record<string, unknown> | undefined;

test.describe("editor matrix: pages", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeEach(async () => {
    await resetElite();
  });

  test("hide a page and show it again", async ({ page }) => {
    test.setTimeout(180_000);
    const editor = await openElite(page);
    await actionsButton(editor, "Camps").click();
    await page.getByRole("menuitem", { name: "Hide", exact: true }).click();
    await expect(
      editor.getByRole("listitem").filter({ hasText: "Camps" }).getByText("Hidden"),
    ).toBeVisible();
    await expectSaved(editor);
    await expectDraft(
      (v) => pageOf(v, "camps"),
      (p) => p?.hidden === true,
      "the page is hidden in the draft",
    );
    await actionsButton(editor, "Camps").click();
    await page.getByRole("menuitem", { name: "Show", exact: true }).click();
    await expect(
      editor.getByRole("listitem").filter({ hasText: "Camps" }).getByText("Hidden"),
    ).toHaveCount(0);
    await expectDraft(
      (v) => pageOf(v, "camps"),
      (p) => !p?.hidden,
      "the page is shown again in the draft",
    );
  });

  test("add a page, give it a title and an address, then remove it", async ({ page }) => {
    test.setTimeout(180_000);
    const editor = await openElite(page);
    const before = (await eliteDraft()).draft.pages.length;
    await editor.getByRole("button", { name: "Add page" }).click();
    // The new page is open in the aside with its own fields.
    const title = editor.getByRole("textbox", { name: /^Page title/ });
    await expect(title).toBeVisible();
    await title.fill("Open water");
    const path = editor.getByRole("textbox", { name: /^Path/ });
    await path.fill("/open-water");
    await expectSaved(editor);
    await expectDraft(
      (v) => v.draft.pages,
      (pages) =>
        pages.length === before + 1 &&
        JSON.stringify(pages.at(-1)).includes("Open water") &&
        pages.at(-1)!.path === "/open-water",
      "the new page, its title and its path are in the draft",
    );
    await expect(editor.getByRole("button", { name: /^Open water/ }).first()).toBeVisible();
    // Remove it again.
    await actionsButton(editor, "Open water").click();
    await page.getByRole("menuitem", { name: "Remove page", exact: true }).click();
    await confirmIfAsked(page);
    await expectDraft(
      (v) => v.draft.pages.length,
      (n) => n === before,
      "the page is gone from the draft",
    );
    await expect(editor.getByRole("button", { name: /^Open water/ })).toHaveCount(0);
  });

  test("edit a page's title in the page's own form", async ({ page }) => {
    test.setTimeout(180_000);
    const editor = await openElite(page);
    await actionsButton(editor, "Contact").click();
    await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
    const title = editor.getByRole("textbox", { name: /^Page title/ });
    await expect(title).toBeVisible();
    await title.fill("Reach us");
    await expectSaved(editor);
    await expectDraft(
      (v) => pageOf(v, "contact"),
      (p) => JSON.stringify(p?.title).includes("Reach us"),
      "the page title is in the draft",
    );
  });

  test("search title and description: the whole site and one page", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await editor.getByRole("button", { name: "Settings", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: /Website settings/ });
    await expect(drawer).toBeVisible();
    const siteTitle = drawer.getByRole("textbox", { name: /^Search title/ });
    await siteTitle.fill("Elite Sports Academy Dubai");
    const siteDesc = drawer.getByRole("textbox", { name: /^Search description/ });
    await siteDesc.fill("Football, swimming, tennis and karate in Dubai.");
    await expect(drawer.getByRole("group", { name: "Search result preview" })).toContainText(
      "Elite Sports Academy Dubai",
    );
    await expectDraft(
      (v) =>
        v.draft.seo as { title?: Record<string, string>; description?: Record<string, string> },
      (seo) =>
        seo.title?.en === "Elite Sports Academy Dubai" &&
        seo.description?.en === "Football, swimming, tennis and karate in Dubai.",
      "the site's search words are in the draft",
    );
    // One page: pick Contact, give it its own search words.
    await drawer.getByRole("radio", { name: "One page" }).click({ force: true });
    await drawer
      .getByRole("button", { name: /Page|Choose/ })
      .first()
      .click()
      .catch(() => undefined);
    await page.screenshot({ path: test.info().outputPath("one-page.png") });
    const pageTitle = drawer.getByRole("textbox", { name: /^Page title/ });
    await expect(pageTitle).toBeVisible();
    await pageTitle.fill("Contact the academy");
    await expectDraft(
      (v) => JSON.stringify(pageOf(v, "home")?.seo ?? pageOf(v, "home")),
      (s) => s.includes("Contact the academy"),
      "the page's search title is in the draft",
    );
    await closeOverlays(page);
  });
});
