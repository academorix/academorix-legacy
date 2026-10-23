import { expect, test as setup, type Page } from "@playwright/test";

import { ConsoleSignIn } from "../support/console-auth";
import { markWhatsNewSeen, resetLocale, setToursAutoplay } from "../support/tours";
import { personas, storageStatePath, type ConsolePersona } from "../support/personas";

/*
 * Signs each console persona in once through the real UI and saves the storage state
 * (the Better Auth session cookie + the "necessary only" consent choice) for the journeys.
 */

/**
 * A fresh seeded account opens its onboarding journey on the first visit (spec 045 1.1), which
 * would cover every page under test. "Finish later" is recorded server-side (the summary stops
 * saying `autoOpen`), so doing it once here keeps every later test on the page it asked for.
 */
async function putOffJourneys(page: Page) {
  const later = page.getByRole("button", { name: "Finish later" });
  for (let i = 0; i < 3; i++) {
    const summary = page.waitForResponse((r) => r.url().includes("/onboarding/summary"));
    await page.goto("/");
    await summary;
    const opened = await page
      .waitForURL(/\/onboarding\//, { timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    if (!opened) break;
    await later.click();
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"));
  }
  await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
}

for (const key of [
  "owner",
  "frontDesk",
  "consoleCoach",
] as const satisfies readonly ConsolePersona[]) {
  setup(`sign in as ${key}`, async ({ page }) => {
    await new ConsoleSignIn(page).signIn(personas[key].email);
    // Before the first full load: a saved Arabic choice would hydrate into localStorage, land in
    // the storage state and be uploaded back to the account.
    await resetLocale(page.request);
    await page.evaluate(() => {
      localStorage.removeItem("academorix.console.locale");
      localStorage.removeItem("academorix.console.digits");
    });
    await putOffJourneys(page);
    await setToursAutoplay(page.request, false);
    await markWhatsNewSeen(page.request);
    // Again: the reload above uploads the browser's English default as the account's choice, and
    // the Arabic specs pick Arabic in the browser, which a saved account locale would override.
    await resetLocale(page.request);
    await page.context().storageState({ path: storageStatePath(key) });
  });
}
