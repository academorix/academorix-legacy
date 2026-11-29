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
  sectionAction,
  sectionNames,
  sectionRow,
  sectionsOf,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 1: the section operations of the Website editor on Elite's draft, each
 * checked in the editor AND in the backend's draft (the editor saves as you type): add, duplicate,
 * remove, reorder by the menu, by keyboard and by dragging; undo and redo by the buttons and the
 * keys across several kinds of edit. Elite's draft is put back to what is live before each test.
 */

test.describe("editor matrix: sections", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeEach(async () => {
    await resetElite();
  });

  test("add a section from the library: it is in the list and in the backend draft", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const editor = await openElite(page);
    const before = sectionsOf(await eliteDraft()).length;
    await editor.getByRole("button", { name: "Add section" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a section" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /^Text A heading/ }).click();
    await expect(sectionRow(editor, "Text")).toBeVisible();
    await expectSaved(editor);
    await expectDraft(
      (v) => sectionsOf(v),
      (s) =>
        (s.length === before + 1 && s.at(-1)?.kind === "text") || s.some((x) => x.kind === "text"),
      "the backend draft holds the new Text section",
    );
  });

  test("duplicate and remove a section", async ({ page }) => {
    test.setTimeout(180_000);
    const editor = await openElite(page);
    const before = sectionsOf(await eliteDraft()).length;
    await sectionAction(editor, page, "Numbers", "Duplicate");
    await expectSaved(editor);
    await expect
      .poll(async () => (await sectionNames(editor)).filter((n) => n.startsWith("Numbers")).length)
      .toBe(2);
    await expectDraft(
      (v) => sectionsOf(v),
      (s) => s.filter((x) => x.kind === "numbers").length === 2 && s.length === before + 1,
      "two Numbers sections in the draft",
    );
    // Remove the copy (the second one).
    await actionsButton(editor, "Numbers").last().click();
    await page.getByRole("menuitem", { name: "Remove", exact: true }).click();
    await confirmIfAsked(page);
    await expect
      .poll(async () => (await sectionNames(editor)).filter((n) => n.startsWith("Numbers")).length)
      .toBe(1);
    await expectDraft(
      (v) => sectionsOf(v),
      (s) => s.length === before,
      "the copy is gone from the draft",
    );
  });

  test("reorder by the menu (Move down) and by keyboard", async ({ page }) => {
    test.setTimeout(180_000);
    const editor = await openElite(page);
    const start = await sectionNames(editor);
    expect(start[0]).toBe("Hero");
    const kinds = sectionsOf(await eliteDraft()).map((s) => s.kind);
    await sectionAction(editor, page, "Hero", "Move down");
    await expectSaved(editor);
    const afterMenu = [start[1]!, start[0]!, ...start.slice(2)];
    await expect.poll(async () => sectionNames(editor)).toEqual(afterMenu);
    const kindsMenu = [kinds[1]!, kinds[0]!, ...kinds.slice(2)];
    await expectDraft(
      (v) => sectionsOf(v).map((s) => s.kind),
      (k) => k.join() === kindsMenu.join(),
      "menu move reached the backend",
    );
    // Keyboard: focus Hero's Move handle, Space picks it up, ArrowDown moves it, Space drops it.
    const handle = editor.getByRole("button", { name: "Move Hero" });
    await handle.focus();
    await page.keyboard.press("Space");
    await page.waitForTimeout(300);
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(300);
    await page.keyboard.press("Space");
    const afterKeys = [afterMenu[0]!, afterMenu[2]!, afterMenu[1]!, ...afterMenu.slice(3)];
    await expect.poll(async () => sectionNames(editor)).toEqual(afterKeys);
    const kindsKeys = [kindsMenu[0]!, kindsMenu[2]!, kindsMenu[1]!, ...kindsMenu.slice(3)];
    await expectDraft(
      (v) => sectionsOf(v).map((s) => s.kind),
      (k) => k.join() === kindsKeys.join(),
      "keyboard move reached the backend",
    );
  });

  test("reorder by dragging the handle", async ({ page }) => {
    test.setTimeout(180_000);
    // A tall window, so every row of the list is on screen for the pointer.
    const editor = await openElite(page, 1440, 1700);
    const handle = editor.getByRole("button", { name: "Move Numbers" });
    const names = await sectionNames(editor);
    const numbersAt = names.indexOf("Numbers");
    // Drop it on the row two places below: it ends up below where it started.
    const target = editor.getByRole("button", { name: `Move ${names[numbersAt + 2]}` });
    await handle.scrollIntoViewIfNeeded();
    await handle.hover();
    const a = (await handle.boundingBox())!;
    const b = (await target.boundingBox())!;
    // dnd-kit measures the rows after the pick-up: move in small steps, let it settle over the
    // target row, then drop.
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 12, { steps: 6 });
    await page.waitForTimeout(250);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 8, { steps: 20 });
    await page.waitForTimeout(400);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 10, { steps: 3 });
    await expect(editor.locator("[data-dragging]")).toHaveCount(1);
    await page.waitForTimeout(250);
    await page.mouse.up();
    await expect
      .poll(async () => (await sectionNames(editor)).indexOf("Numbers"))
      .toBeGreaterThan(numbersAt);
    await expectSaved(editor);
    await expectDraft(
      (v) => sectionsOf(v).map((s) => s.kind),
      (k) => k.indexOf("numbers") > numbersAt,
      "the drag reached the backend",
    );
  });

  test("undo and redo by the buttons across add, edit, move and hide", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    const original = await sectionNames(editor);
    // The toolbar's buttons (a toast after Hide or Remove also offers an "Undo").
    const bar = editor.getByRole("toolbar", { name: "Editor toolbar" });
    const undo = bar.getByRole("button", { name: "Undo", exact: true });
    const redo = bar.getByRole("button", { name: "Redo", exact: true });
    await expect(undo).toBeDisabled();
    // 1. add a section, 2. edit the Hero title, 3. move Numbers down, 4. hide Features.
    await editor.getByRole("button", { name: "Add section" }).click();
    await page
      .getByRole("dialog", { name: "Add a section" })
      .getByRole("button", { name: /^Text A heading/ })
      .click();
    await closeOverlays(page);
    await sectionRow(editor, "Hero").click();
    const title = editor.getByRole("textbox", { name: /^Title/ });
    const heroOriginal = await title.inputValue();
    await title.fill("Undo me");
    await sectionAction(editor, page, "Numbers", "Move down");
    await sectionAction(editor, page, "Features", "Hide");
    await expectSaved(editor);
    const edited = await sectionNames(editor);
    expect(edited).not.toEqual(original);
    // Undo until the buttons say there is nothing more.
    for (let i = 0; i < 10 && (await undo.isEnabled()); i++) await undo.click();
    await expect(undo).toBeDisabled();
    await expect.poll(async () => sectionNames(editor)).toEqual(original);
    await sectionRow(editor, "Hero").click();
    await expect(editor.getByRole("textbox", { name: /^Title/ })).toHaveValue(heroOriginal);
    await expect(redo).toBeEnabled();
    // Redo everything: the edited list and the Hero title are back.
    for (let i = 0; i < 10 && (await redo.isEnabled()); i++) await redo.click();
    await expect.poll(async () => sectionNames(editor)).toEqual(edited);
    await expect(editor.getByRole("textbox", { name: /^Title/ })).toHaveValue("Undo me");
    await expectSaved(editor);
    await expectDraft(
      (v) => sectionsOf(v).find((s) => s.id === "hero"),
      (h) => JSON.stringify(h).includes("Undo me"),
      "the redone title is in the backend draft",
    );
  });

  test("undo and redo by the keys (Ctrl or Cmd + Z, + Shift)", async ({ page }) => {
    test.setTimeout(180_000);
    const editor = await openElite(page);
    const original = await sectionNames(editor);
    await sectionAction(editor, page, "Hero", "Move down");
    await expectSaved(editor);
    expect(await sectionNames(editor)).not.toEqual(original);
    await editor.getByRole("heading", { name: /Pages and sections/ }).click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => sectionNames(editor)).toEqual(original);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect
      .poll(async () => (await sectionNames(editor)).slice(0, 2))
      .toEqual([original[1], "Hero"]);
  });
});
