import { expect, test as setup, type Page } from "@playwright/test";

import { ConsoleSignIn } from "../support/console-auth";
import { ConsoleReadiness } from "../support/console-ready";
import { GATE_HOP_MS, SETUP_TIMEOUT_MS, STEP_MS } from "../support/console-ready-policy";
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
async function putOffJourneys(page: Page, who: string) {
  // The summary's answer is the readiness signal, on the setup's own budget (ACA-2236).
  const ready = new ConsoleReadiness(page, who);
  const later = page.getByRole("button", { name: "Finish later" });
  for (let i = 0; i < 3; i++) {
    await ready.loadHome();
    const opened = await page
      .waitForURL(/\/onboarding\//, { timeout: GATE_HOP_MS })
      .then(() => true)
      .catch(() => false);
    if (!opened) break;
    await later.click({ timeout: STEP_MS });
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"), { timeout: STEP_MS });
  }
  await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible({
    timeout: STEP_MS,
  });
}

for (const key of [
  "owner",
  "frontDesk",
  "consoleCoach",
] as const satisfies readonly ConsolePersona[]) {
  setup(`sign in as ${key}`, async ({ page }) => {
    setup.setTimeout(SETUP_TIMEOUT_MS);
    await new ConsoleSignIn(page).signIn(personas[key].email);
    // Before the first full load: a saved Arabic choice would hydrate into localStorage, land in
    // the storage state and be uploaded back to the account.
    await resetLocale(page.request);
    await page.evaluate(() => {
      localStorage.removeItem("academorix.console.locale");
      localStorage.removeItem("academorix.console.digits");
    });
    await putOffJourneys(page, key);
    await setToursAutoplay(page.request, false);
    await markWhatsNewSeen(page.request);
    // Again: the reload above uploads the browser's English default as the account's choice, and
    // the Arabic specs pick Arabic in the browser, which a saved account locale would override.
    await resetLocale(page.request);
    await page.context().storageState({ path: storageStatePath(key) });
  });
}
