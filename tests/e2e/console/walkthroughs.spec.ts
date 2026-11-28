import type { Page } from "@playwright/test";

import { expect, openConsole, test } from "../support/console-test";
import { storageStatePath } from "../support/personas";
import { markWhatsNewSeen, setToursAutoplay } from "../support/tours";

/*
 * Walkthrough stories on the console (spec 053, task 4.9). The `walkthroughs` flag is on in
 * development, which is what this suite runs against. Seen Records live on the server (user
 * scope), so the tests run in order and each starts from "Replay all tours".
 *
 * Section under test: People (`/people/athletes`, story `console.people`) as the owner.
 */
const PEOPLE = "/people/athletes";
// The provider waits 900 ms after a page settles before opening a first-visit story.
const SETTLE_MS = 2_500;

const storyDialog = (page: Page) => page.getByTestId("story-dialog");

async function replayAllTours(page: Page) {
  await openConsole(page, "/");
  // A first-visit story may open on Overview; put it away before reaching the account menu.
  await page.waitForTimeout(SETTLE_MS);
  if (await storyDialog(page).isVisible())
    await storyDialog(page).getByRole("button", { name: "Skip tour" }).click();
  await page.getByRole("button", { name: /^Account: / }).click();
  // Preferences is a view inside the account drawer (the drawer's root is a list of rows).
  const drawer = page.getByRole("dialog", { name: /^(Account|الحساب)$/ });
  await drawer.getByTestId("account-row-preferences").click();
  const prefs = drawer.getByTestId("preferences-view");
  await prefs.getByRole("button", { name: "Replay all tours" }).click();
  await page.getByRole("button", { name: "Replay tours" }).click();
  await expect(page.getByText("Tours will show again on your next visit")).toBeVisible();
  await drawer
    .getByRole("button", { name: /^(Close|إغلاق)$/ })
    .first()
    .click();
  await expect(drawer).toBeHidden();
  // Replaying clears "What's new" too; keep it from opening over the story under test.
  await markWhatsNewSeen(page.request);
}

async function expectNoStory(page: Page) {
  await page.waitForTimeout(SETTLE_MS);
  await expect(storyDialog(page)).toHaveCount(0);
}

test.describe("walkthrough stories (owner)", () => {
  test.describe.configure({ mode: "serial" });
  // The sign-in setup turns autoplay off for every other suite; this one needs it on.
  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: storageStatePath("owner") });
    await setToursAutoplay(ctx.request, true);
    await ctx.close();
  });
  test.afterAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: storageStatePath("owner") });
    await setToursAutoplay(ctx.request, false);
    await ctx.close();
  });

  test("first visit opens once; Skip is recorded and survives a reload and another browser", async ({
    page,
    browser,
  }) => {
    await replayAllTours(page);

    await openConsole(page, PEOPLE);
    const dialog = storyDialog(page);
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(dialog.getByText("1 of 4")).toBeVisible();
    await dialog.getByRole("button", { name: "Skip tour" }).click();
    await expect(dialog).toBeHidden();

    // Same page load, back to the section: not again.
    await page.getByRole("heading", { name: "Athletes", level: 1 }).waitFor();
    await expectNoStory(page);

    // Reload: the record is kept.
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    await expectNoStory(page);

    // A second browser context (fresh localStorage, same account): the server record holds.
    const other = await browser.newContext({ storageState: storageStatePath("owner") });
    try {
      const second = await other.newPage();
      await openConsole(second, PEOPLE);
      await expectNoStory(second);
    } finally {
      await other.close();
    }
  });

  test("the info button beside the title replays the section's story", async ({ page }) => {
    await openConsole(page, PEOPLE);
    await expectNoStory(page);
    // The ⓘ beside the title opens the page's help card; its "Learn more" replays the section's story.
    await page.getByTestId("page-help-button").click();
    await page.getByRole("dialog").getByRole("button", { name: "Learn more" }).click();
    const dialog = storyDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("1 of 4")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // A replay of a seen story does not reset it.
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    await expectNoStory(page);
  });

  test("Replay all tours shows the section's story again on the next visit", async ({ page }) => {
    await replayAllTours(page);
    await openConsole(page, PEOPLE);
    const dialog = storyDialog(page);
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    // Leave it seen for the rest of the suite.
    await dialog.getByRole("button", { name: "Skip tour" }).click();
    await expect(dialog).toBeHidden();
  });
});
