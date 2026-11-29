import { expect, test, type Page } from "@playwright/test";

import { publishDocument } from "../support/sites-revamp/editor-api";
import {
  canDevSignIn,
  closeOverlays,
  eliteDraft,
  eliteOwner,
  openElite,
  publishNow,
  resetElite,
  signInStrong,
  editorOf,
} from "../support/sites-revamp/editor-matrix";
import { ELITE_SITE } from "../support/sites-revamp/env";

/*
 * Sites revamp, matrix, part 10: taking the site offline and bringing it back, from the editor's
 * Settings, "Going back". The action changes what every visitor sees, so the server asks for a
 * second factor proved in the last 10 minutes ("Confirm it's you").
 *
 * - A signed-in session with no fresh factor: the dialog opens, a code is sent by email, five wrong
 *   codes are counted in words ("You have 4 tries left" ... then the lock), and nothing goes offline.
 * - A session that counts as signed in with a second factor (the local dev sign-in's flag): the
 *   action goes through, the live site answers its not-found page, and Publish brings it back.
 *
 * The right emailed code cannot be read back on a local stack (it is only kept in the identity
 * service's memory for its own tests), so "the right code is accepted" is not driven here; the
 * server-side step-up is covered by identity's own tests and by journey 10 (take offline with a
 * strong session over the API).
 */

let liveAtStart: unknown = null;

async function openGoingBack(page: Page) {
  const editor = editorOf(page);
  await editor.getByRole("button", { name: "Settings", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: /Website settings/ });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Going back", exact: true }).click();
  return drawer;
}

test.describe("editor matrix: take the site offline and back", () => {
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

  test("without a fresh second factor: a code is asked for, five wrong codes are counted, nothing goes offline", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await openElite(page);
    const drawer = await openGoingBack(page);
    await drawer.getByRole("button", { name: "Take offline" }).click();
    // A plain "Take the website offline?" question may come first; answer it.
    const ask = page
      .getByRole("alertdialog", { name: /Take the website offline\?/ })
      .or(page.getByRole("dialog", { name: /Take the website offline\?/ }));
    if (
      await ask
        .first()
        .isVisible({ timeout: 3_000 })
        .catch(() => false)
    )
      await ask
        .first()
        .getByRole("button", { name: /^Take (the website )?offline/ })
        .click();
    const confirm = page.getByRole("dialog", { name: "Confirm it's you" });
    await expect(confirm).toBeVisible({ timeout: 30_000 });
    await expect(confirm).toContainText("Take the website offline");
    await expect(confirm).toContainText(/We check it's you before this/);
    await page.screenshot({ path: test.info().outputPath("step-up-ask.png") });
    await confirm.getByRole("button", { name: /^Send a code to / }).click();
    await expect(confirm).toContainText(/We sent a 6-digit code/, { timeout: 30_000 });
    const field = confirm.getByRole("textbox").first();
    // Five wrong codes: each says how many tries are left; the fifth is the lock.
    for (let tries = 4; tries >= 0; tries--) {
      await field.fill("000000");
      if (tries > 0) {
        await expect(confirm.getByText(/That code isn't right/)).toContainText(
          tries === 1 ? "You have 1 try left." : `You have ${tries} tries left.`,
          { timeout: 30_000 },
        );
        await field.fill("");
      }
    }
    await expect(confirm.getByText(/Too many wrong codes/)).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: test.info().outputPath("step-up-locked.png") });
    await page.keyboard.press("Escape");
    await closeOverlays(page);
    // Nothing went offline: the backend still holds the published copy.
    const view = await eliteDraft();
    expect(view.published).not.toBeNull();
  });

  test("with a fresh second factor: the site goes offline, the live site answers not found, Publish brings it back", async ({
    page,
  }) => {
    test.setTimeout(420_000);
    await signInStrong(page);
    const editor = editorOf(page);
    await expect(editor.getByRole("button", { name: "Add section" })).toBeVisible({
      timeout: 120_000,
    });
    const drawer = await openGoingBack(page);
    await drawer.getByRole("button", { name: "Take offline" }).click();
    const ask = page
      .getByRole("alertdialog", { name: /Take the website offline\?/ })
      .or(page.getByRole("dialog", { name: /Take the website offline\?/ }));
    if (
      await ask
        .first()
        .isVisible({ timeout: 3_000 })
        .catch(() => false)
    )
      await ask
        .first()
        .getByRole("button", { name: /^Take (the website )?offline/ })
        .click();
    const stepUp = page.getByRole("dialog", { name: "Confirm it's you" });
    const done = page.getByText("The website is offline").first();
    await expect(done.or(stepUp)).toBeVisible({ timeout: 60_000 });
    if (await stepUp.isVisible()) {
      await page.screenshot({ path: test.info().outputPath("strong-session-still-asked.png") });
      throw new Error(
        "a session signed in with a second factor was still asked to confirm: the browser session " +
          "made by the console hand-off does not carry the flag (identity: console-handoff)",
      );
    }
    await expect.poll(async () => (await eliteDraft()).published, { timeout: 30_000 }).toBeNull();
    await page.screenshot({ path: test.info().outputPath("offline-done.png") });
    // The public site stops answering within a minute or two (the cache is short).
    await expect
      .poll(
        async () =>
          (await fetch(`${ELITE_SITE}/`, { headers: { "cache-control": "no-cache" } })).status,
        {
          timeout: 180_000,
          intervals: [2_000, 3_000, 5_000],
          message: "the live site answers 'page not found' once the site is offline",
        },
      )
      .toBe(404);
    // Bring it back: Publish in the editor (the draft was kept).
    await closeOverlays(page);
    await publishNow(page, editor);
    await expect
      .poll(async () => (await eliteDraft()).published, { timeout: 30_000 })
      .not.toBeNull();
    await expect
      .poll(
        async () =>
          (await fetch(`${ELITE_SITE}/`, { headers: { "cache-control": "no-cache" } })).status,
        {
          timeout: 180_000,
          intervals: [2_000, 3_000, 5_000],
          message: "the live site is back after Publish",
        },
      )
      .toBe(200);
  });
});
