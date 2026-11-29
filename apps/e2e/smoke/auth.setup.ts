import { test as setup } from "@playwright/test";

import { LiveSignIn } from "../support/live/sign-in";
import { smokeAcademy, smokeEnv, statePath } from "./support/env";

// Fails fast (once, with the variable names) when the suite is not configured, then signs in
// both smoke accounts through the real UI and saves their sessions for the specs.
setup("smoke environment is configured", () => {
  smokeEnv();
});

setup("sign in as the smoke user and the smoke coach", async ({ browser }) => {
  const env = smokeEnv();
  for (const [who, email, password] of [
    ["user", env.SMOKE_USER_EMAIL, env.SMOKE_USER_PASSWORD],
    ["coach", env.SMOKE_COACH_EMAIL, env.SMOKE_COACH_PASSWORD],
  ] as const) {
    const context = await browser.newContext({ baseURL: env.SMOKE_CONSOLE_URL });
    const page = await context.newPage();
    await new LiveSignIn(page).signIn(email, password, smokeAcademy());
    await context.storageState({ path: statePath(who) });
    await context.close();
  }
});
