import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

/*
 * ACA-3017 (HIGH: child data, consent): safety reads `care.consentDataMinimum`. With it on, a
 * guardian's consent decision for an athlete safety's own copy still shows as a child is checked
 * against people's birth date (the owner of it) before it stands (core.ts
 * `refuseGuardianDecisionForAdultNow`), so a staff correction to 18 or over refuses at once, not
 * after the copy catches up. Off, or a store that cannot be read, reads as off: the decision is
 * judged from safety's copy alone, as before. OFF in production until its staging run.
 */

/** The platform flag that turns the check on. */
export const CONSENT_DATA_MINIMUM_FLAG = "care.consentDataMinimum";

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const consentDataMinimumGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: CONSENT_DATA_MINIMUM_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("consent data minimum: flag unreadable; the decision is judged from safety's copy", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};
