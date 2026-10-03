import { expect, test as setup } from "@playwright/test";

import { listedDemoEmails } from "../support/live/api";
import { API_URL, demoPassword, isLocalApi } from "../support/live/env";
import { livePersonaState, staff, type LiveStaffKey } from "../support/live/personas";
import { LiveSignIn } from "../support/live/sign-in";

/*
 * Runs once before the journeys:
 *   1. the backend is up and carries the dev seed (GET /dev/demo-accounts lists the demo people);
 *   2. each console persona signs in through the real UI and the session is saved for the specs.
 * No password in the shell → step 2 is skipped (persona journeys then skip themselves).
 */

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
    setup.skip(password === undefined, "ACADEMORIX_DEMO_PASSWORD is not set");
    if (password === undefined) return;
    await new LiveSignIn(page).signIn(staff[key].email, password);
    await page.context().storageState({ path: livePersonaState(key) });
  });
}
