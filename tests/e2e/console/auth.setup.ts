import { test as setup } from "@playwright/test";

import { ConsoleSignIn } from "../support/console-auth";
import { personas, storageStatePath, type ConsolePersona } from "../support/personas";

/*
 * Signs each console persona in once through the real UI and saves the storage state
 * (the Better Auth session cookie + the "necessary only" consent choice) for the journeys.
 */
for (const key of [
  "owner",
  "frontDesk",
  "consoleCoach",
] as const satisfies readonly ConsolePersona[]) {
  setup(`sign in as ${key}`, async ({ page }) => {
    await new ConsoleSignIn(page).signIn(personas[key].email);
    await page.context().storageState({ path: storageStatePath(key) });
  });
}
