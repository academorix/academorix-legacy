import { test as base, expect } from "@playwright/test";

import { devSessionAllowed } from "../dev-session-guard";
import { API_URL, demoPassword, isLocalApi } from "./env";
import { livePersonaState, type LiveStaffKey } from "./personas";

/*
 * The live-journey test object. `persona` selects a signed-in console session saved by
 * src/__tests__/journeys/auth.setup.ts; `persona: null` starts signed out (sign-up, sign-in, RTL pre-auth).
 * Persona journeys skip — they never fail on a missing secret — when the shell has no demo
 * password and the backend is not local (a local one signs in password-less, src/__tests__/journeys/auth.setup.ts);
 * API-only journeys do not use this object.
 */
interface LiveFixtures {
  persona: LiveStaffKey | null;
  /** Auto: skip a signed-in journey when there is no demo password to have signed in with. */
  needsPassword: void;
  /** Auto: the journeys need the dev seed and the local-only dev hooks, so skip anywhere else. */
  localBackend: void;
}

export const test = base.extend<LiveFixtures>({
  persona: ["owner", { option: true }],
  localBackend: [
    async ({ persona }, provide, testInfo) => {
      testInfo.skip(
        !isLocalApi,
        `${API_URL} is not a local backend: the demo seed and /dev/* hooks exist only locally ` +
          '(apps/academorix/help/src/internal/runbooks/testing.md, "Staging")',
      );
      void persona;
      await provide();
    },
    { auto: true },
  ],
  needsPassword: [
    async ({ persona }, provide, testInfo) => {
      testInfo.skip(
        persona !== null &&
          demoPassword() === undefined &&
          !devSessionAllowed(API_URL, demoPassword()),
        "ACADEMORIX_DEMO_PASSWORD is not set and the backend is not local: cannot sign in (see apps/academorix/help/src/internal/runbooks/testing.md)",
      );
      await provide();
    },
    { auto: true },
  ],
  storageState: async ({ persona }, provide) => {
    await provide(persona ? livePersonaState(persona) : { cookies: [], origins: [] });
  },
});

export { expect };
