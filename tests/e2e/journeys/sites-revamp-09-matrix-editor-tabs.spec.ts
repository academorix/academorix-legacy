import { expect, test, type Page } from "@playwright/test";

import {
  canDevSignIn,
  closeOverlays,
  eliteDraft,
  eliteOwner,
  expectDraft,
  expectSaved,
  openElite,
  resetElite,
  sectionRow,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 7: every tab and drawer of the editor on Elite's draft. Settings
 * (search and sharing, generated pages, the app banner), Design, Words, Policies (the trial words),
 * the Announcement bar, and the Teams page's website switches. Each change is read back from the
 * backend (the draft, or the service that owns the setting) and put back at the end.
 */

const json = (v: unknown): string => JSON.stringify(v);

async function openSettings(page: Page) {
  const editor = page.getByTestId("website-editor");
  await editor.getByRole("button", { name: "Settings", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: /Website settings/ });
  await expect(drawer).toBeVisible();
  return drawer;
}

test.describe("editor matrix: tabs and drawers", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  let trialAtStart: unknown = { kind: "free" };
  test.beforeAll(async () => {
    const s = await eliteOwner();
    try {
      trialAtStart = (await s.get<{ terms: { trial: unknown } }>("/marketing/site/v2/policies"))
        .terms.trial;
    } finally {
      await s.dispose();
    }
  });
  test.afterAll(async () => {
    // The Policies test changes the trial words: put them back as they were.
    const s = await eliteOwner();
    try {
      await s.send("PUT", "/marketing/site/v2/trial-terms", { trial: trialAtStart, vatNote: null });
    } finally {
      await s.dispose();
    }
  });
  test.beforeEach(async () => {
    await resetElite();
  });

  test("Settings: hide from search, generated pages and the app banner reach the draft", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await openElite(page);
    const drawer = await openSettings(page);
    // What each switch owns in the draft; an absent key and a false one mean the same.
    const keys = (d: Record<string, unknown>) =>
      json({
        seo: (d.seo as { noIndex?: boolean } | undefined)?.noIndex ?? false,
        generated: d.generated ?? null,
        appBanner: d.appBanner ?? null,
      });
    const base = keys((await eliteDraft()).draft);
    let last = base;
    const switches = [
      /Hide the whole site from search engines/,
      /Camps and events page/,
      /A page for each branch/,
      /Show the app banner on phones/,
    ];
    for (const name of switches) {
      const toggle = drawer.getByRole("switch", { name });
      await toggle.scrollIntoViewIfNeeded();
      const was = await toggle.isChecked();
      await toggle.click({ force: true });
      if (was) await expect(toggle).not.toBeChecked();
      else await expect(toggle).toBeChecked();
      const before = last;
      await expect
        .poll(async () => keys((await eliteDraft()).draft), {
          timeout: 30_000,
          message: `${name} reached the backend draft`,
        })
        .not.toBe(before);
      last = keys((await eliteDraft()).draft);
    }
    // Turn them all back: the three keys are what they were.
    for (const name of [...switches].reverse()) {
      const toggle = drawer.getByRole("switch", { name });
      await toggle.scrollIntoViewIfNeeded();
      await toggle.click({ force: true });
    }
    await expect.poll(async () => keys((await eliteDraft()).draft), { timeout: 30_000 }).toBe(base);
    await closeOverlays(page);
  });

  test("Design: style and light or dark reach the draft", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await editor.getByRole("tab", { name: "Design" }).click();
    const panel = editor.getByRole("tabpanel", { name: "Design" });
    await expect(panel).toBeVisible();
    await panel
      .getByRole("radiogroup", { name: "Style" })
      .getByRole("radio", { name: /^Clean/ })
      .click({ force: true });
    await expectDraft(
      (v) => v.draft.design as { preset?: string },
      (d) => d.preset === "clean",
      "the Clean style is in the draft",
    );
    await panel
      .getByRole("radiogroup", { name: "Light or dark" })
      .getByRole("radio", { name: /^Dark/ })
      .click({ force: true });
    await expectDraft(
      (v) => v.draft.design as { mode?: string },
      (d) => d.mode === "dark",
      "the Dark mode is in the draft",
    );
    // Dark is fixed: the visitor's own switch no longer applies (its switch is locked, with the reason).
    await expect(
      panel.getByRole("switch", { name: /Let visitors switch light and dark/ }),
    ).toBeDisabled();
    // Type: a vetted pairing for the site and the emails.
    const before = JSON.stringify((await eliteDraft()).draft.design);
    await panel
      .getByRole("radiogroup", { name: "Type pairing" })
      .getByRole("radio", { name: /^Modern/ })
      .click({ force: true });
    await expectDraft(
      (v) => JSON.stringify(v.draft.design),
      (d) => d !== before && d.toLowerCase().includes("modern"),
      "the Modern type pairing is in the draft",
    );
    await expectSaved(editor);
  });

  test("Words: a phrase saves as you type, shows its chip, and goes back to the default", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await editor.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Words" }).click();
    const drawer = page.getByRole("dialog", { name: "Words" });
    await expect(drawer).toBeVisible();
    const field = drawer.getByRole("textbox", { name: /Your words/ }).first();
    await field.fill("Try a free session");
    // The row says the words are the academy's own, and the head counts the change.
    await expect(drawer.getByText("Your words", { exact: true }).first()).toBeVisible();
    await expect(drawer.getByText(/^1 of \d+ changed$/)).toBeVisible({ timeout: 30_000 });
    const s = await eliteOwner();
    try {
      await expect
        .poll(
          async () =>
            json(await s.get<unknown>("/marketing/site/v2/words")).includes("Try a free session"),
          { timeout: 30_000, message: "the phrase is in the words service" },
        )
        .toBe(true);
      // Too long for a button (32 characters): the field refuses more and nothing longer is kept.
      await field.fill("x".repeat(40));
      await expect(field).toHaveValue(/^x{1,32}$/);
      // Back to the platform default.
      await field.fill("Try a free session");
      await drawer.getByRole("button", { name: "Back to default" }).first().click();
      await expect
        .poll(
          async () =>
            json(await s.get<unknown>("/marketing/site/v2/words")).includes("Try a free session"),
          { timeout: 30_000 },
        )
        .toBe(false);
    } finally {
      await s.dispose();
    }
    await closeOverlays(page);
  });

  test("Policies: the three policies are listed, the trial words save, a draft opens and is discarded", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await editor.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Policies" }).click();
    const drawer = page.getByRole("dialog", { name: "Policies" });
    await expect(drawer).toBeVisible();
    for (const name of ["Privacy policy", "Refund and cancellation", "Terms"])
      await expect(drawer.getByRole("region", { name })).toContainText("Published");
    // The trial words: a priced trial, then free again. The server keeps them (Policies endpoint).
    const s = await eliteOwner();
    try {
      const group = drawer.getByRole("radiogroup", { name: "Trial and prices" });
      await group.getByRole("radio", { name: /A trial costs a price/ }).click({ force: true });
      const price = drawer.getByRole("textbox", { name: "Price of a trial" });
      await price.fill("50");
      await price.blur();
      await expect
        .poll(
          async () =>
            (await s.get<{ terms: { trial: { kind: string } } }>("/marketing/site/v2/policies"))
              .terms.trial.kind === "priced",
          { timeout: 30_000 },
        )
        .toBe(true);
      await group.getByRole("radio", { name: /A trial is free/ }).click({ force: true });
      await expect
        .poll(
          async () =>
            (await s.get<{ terms: { trial: { kind: string } } }>("/marketing/site/v2/policies"))
              .terms.trial.kind === "priced",
          { timeout: 30_000 },
        )
        .toBe(false);
    } finally {
      await s.dispose();
    }
    await closeOverlays(page);
  });

  test("Announcement bar: write a message, it reaches the draft; remove it", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await sectionRow(editor, "Header")
      .click()
      .catch(() =>
        editor
          .getByRole("button", { name: /^Header/ })
          .first()
          .click(),
      );
    await editor
      .locator('[data-panel="end"]')
      .getByRole("button", { name: /Announcement bar/ })
      .first()
      .click();
    const message = editor.getByRole("textbox", { name: "Message" });
    await expect(message).toBeVisible();
    await message.fill("Winter camp places are open.");
    await expectSaved(editor);
    await expectDraft(
      (v) => json(v.draft.announcement),
      (a) => a.includes("Winter camp places are open."),
      "the announcement is in the draft",
    );
    await editor
      .locator('[data-panel="end"]')
      .getByRole("button", { name: "Actions for Announcement bar" })
      .click();
    await page.getByRole("menuitem", { name: /Remove/ }).click();
    await expectDraft(
      (v) => v.draft.announcement,
      (a) => a === null || a === undefined,
      "the announcement is removed from the draft",
    );
  });
});
