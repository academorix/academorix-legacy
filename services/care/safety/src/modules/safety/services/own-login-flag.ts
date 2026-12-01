import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { ATHLETE_OWN_LOGIN_FLAG } from "../../../../../../platform/service-kit/own-login";

/*
 * ACA-2775: safety reads `identity.athleteOwnLogin` for the consent owner (core.ts
 * `requireConsentDecider`): with it on, from 18 the athlete decides every consent and a guardian
 * none. Off, or a store that cannot be read, reads as off: the consent owner stays as before.
 */

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const athleteOwnLoginGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: ATHLETE_OWN_LOGIN_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("athlete own login: flag unreadable; the consent owner stays as before", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};
