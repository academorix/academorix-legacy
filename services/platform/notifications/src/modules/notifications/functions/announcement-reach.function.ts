/**
 * @file announcement-reach.function.ts
 * @description Purpose: whether an announcement reaches families at once (ACA-3565, board
 * SettingsStepUp row "Message all families at once"), so `sendAnnouncement` asks "Confirm it's you"
 * when the academy chose so. Boundary: pure (no Encore, no I/O), the same reading of the audience
 * as `resolveAudience` in actions/api.action.ts: no persona chosen means every persona (guardians
 * and athletes included), and a team list keeps the message to those teams.
 * Governing contract: platform/service-kit/step-up-policy.ts (`requireStepUpFor`).
 */

/** The parts of an announcement's audience the rule reads. */
export interface AnnouncementReach {
  teamIds: string[];
  personas: string[];
}

/** The personas `resolveAudience` reads for an audience that names none. */
export const EVERY_ANNOUNCEMENT_PERSONA = ["guardian", "athlete", "coach", "staff"] as const;

/** The personas that are families. */
const FAMILY_PERSONAS: readonly string[] = ["guardian", "athlete"];

/**
 * Whether the announcement goes to families beyond named teams: no team list, and guardians or
 * athletes among its personas (an empty persona list is every persona, families included).
 */
export function reachesAllFamilies(audience: AnnouncementReach): boolean {
  if (audience.teamIds.length > 0) return false;
  const personas: readonly string[] = audience.personas.length
    ? audience.personas
    : EVERY_ANNOUNCEMENT_PERSONA;
  return personas.some((p) => FAMILY_PERSONAS.includes(p));
}
