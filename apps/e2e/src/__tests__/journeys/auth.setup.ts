import { expect, test as setup, type Page } from "@playwright/test";

import { ConsoleReadiness } from "../support/console-ready";
import { GATE_HOP_MS, SETUP_TIMEOUT_MS, STEP_MS } from "../support/console-ready-policy";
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
 * session (src/__tests__/support/dev-session.ts); anywhere else it is skipped (persona journeys skip themselves).
 *
 * The sign-ins run on their own budget (SETUP_TIMEOUT_MS), not the 60 s per-test default: under CI
 * load the backend can take longer than that to answer the console's first reads, and a setup that
 * fails there skips the whole shard (ACA-2236).
 */

/**
 * Keep every journey on the page it asked for, as src/__tests__/console/auth.setup.ts does for its personas: put
 * off the member's onboarding journey (spec 045 1.1, recorded server-side), turn the walkthrough
 * autoplay off and record "What's new" as seen (spec 053, row 15.49: both open modals over the
 * page), drop a saved language, and decline optional analytics so the consent choice is saved
 * with the session.
 */
async function quietConsole(page: Page, who: string) {
  await resetLocale(page.request);
  await setToursAutoplay(page.request, false);
  await markWhatsNewSeen(page.request);
  const ready = new ConsoleReadiness(page, who);
  const later = page.getByRole("button", { name: "Finish later" });
  for (let i = 0; i < 3; i++) {
    // The gate opens the journey from the summary's answer, so wait for that answer first.
    await ready.loadHome();
    const opened = await page
      .waitForURL(/\/onboarding\//, { timeout: GATE_HOP_MS })
      .then(() => true)
      .catch(() => false);
    if (!opened) break;
    await later.click({ timeout: STEP_MS });
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"), { timeout: STEP_MS });
  }
  await expect(shell(page), `the console shell for ${who}`).toBeVisible({ timeout: STEP_MS });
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
      "(`ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/backend seed:dev`) — apps/academorix/docs/src/internal/runbooks/TESTING.md",
  ).toEqual(expect.arrayContaining(Object.values(staff).map((p) => p.email)));
});

for (const key of Object.keys(staff) as LiveStaffKey[]) {
  setup(`sign in as ${key}`, async ({ page }) => {
    setup.setTimeout(SETUP_TIMEOUT_MS);
    const password = demoPassword();
    setup.skip(!isLocalApi, "not a local backend");
    if (password === undefined) {
      setup.skip(!devSessionAllowed(API_URL, password), "ACADEMORIX_DEMO_PASSWORD is not set");
      await devConsoleSignIn(page, { apiUrl: API_URL, email: staff[key].email, academy: ELITE });
      await expect(shell(page), `the console shell after sign-in as ${key}`).toBeVisible({
        timeout: STEP_MS,
      });
    } else await new LiveSignIn(page).signIn(staff[key].email, password);
    await quietConsole(page, key);
    await page.context().storageState({ path: livePersonaState(key) });
  });
}
