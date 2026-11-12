import { expect, test as setup, type Page } from "@playwright/test";

import { listedDemoEmails } from "../support/live/api";
import { API_URL, demoPassword, isLocalApi } from "../support/live/env";
import { ELITE, livePersonaState, staff, type LiveStaffKey } from "../support/live/personas";
import { LiveSignIn } from "../support/live/sign-in";
import { devConsoleSignIn } from "../support/dev-session";
import { devSessionAllowed } from "../support/dev-session-guard";
import { declineConsent, shell } from "../support/live/ui";
import { markWhatsNewSeen, resetLocale, setToursAutoplay } from "../support/tours";

/*
 * Runs once before the journeys:
 *   1. the backend is up and carries the dev seed (GET /dev/demo-accounts lists the demo people);
 *   2. each console persona signs in through the real UI and the session is saved for the specs.
 * No password in the shell: against a LOCAL backend step 2 signs in through the password-less dev
 * session (support/dev-session.ts); anywhere else it is skipped (persona journeys skip themselves).
 */

/**
 * Keep every journey on the page it asked for, as console/auth.setup.ts does for its personas: put
 * off the member's onboarding journey (spec 045 1.1, recorded server-side), turn the walkthrough
 * autoplay off and record "What's new" as seen (spec 053, row 15.49: both open modals over the
 * page), drop a saved language, and decline optional analytics so the consent choice is saved
 * with the session.
 */
async function quietConsole(page: Page) {
  await resetLocale(page.request);
  await setToursAutoplay(page.request, false);
  await markWhatsNewSeen(page.request);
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
  await expect(shell(page)).toBeVisible();
  await declineConsent(page);
  // A load uploads the browser's default language as the account's choice: drop it again.
  await resetLocale(page.request);
  await page.evaluate(() => {
    localStorage.removeItem("academorix.console.locale");
    localStorage.removeItem("academorix.console.digits");
  });
}

setup("the backend is up and seeded", async () => {
  setup.skip(
    !isLocalApi,
    "the demo-accounts listing is local-only; not asserted against a deployed API",
  );
  const emails = await listedDemoEmails();
  expect(
    emails,
    `no demo accounts at ${API_URL}: start \`encore run\` and load the seed ` +
      "(`ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/backend seed:dev`) — docs/TESTING.md",
  ).toEqual(expect.arrayContaining(Object.values(staff).map((p) => p.email)));
});

for (const key of Object.keys(staff) as LiveStaffKey[]) {
  setup(`sign in as ${key}`, async ({ page }) => {
    const password = demoPassword();
    setup.skip(!isLocalApi, "not a local backend");
    if (password === undefined) {
      setup.skip(!devSessionAllowed(API_URL, password), "ACADEMORIX_DEMO_PASSWORD is not set");
      await devConsoleSignIn(page, { apiUrl: API_URL, email: staff[key].email, academy: ELITE });
      await expect(shell(page)).toBeVisible();
    } else await new LiveSignIn(page).signIn(staff[key].email, password);
    await quietConsole(page);
    await page.context().storageState({ path: livePersonaState(key) });
  });
}
