/**
 * The demo accounts the console fixture world ships (packages/api/src/fixtures/world.ts).
 * Any password signs a demo account in; no real credential is involved.
 */
export const personas = {
  /** Academy owner — every console module, and the Designated Safeguarding Lead. */
  owner: { email: "reem@elite.academy", name: "Reem Aziz", role: "Owner" },
  /** Front desk — reception, read-only on structure/seasons, no safeguarding cases. */
  frontDesk: { email: "hessa@elite.academy", name: "Hessa Al Suwaidi", role: "Front desk" },
  /** Coach with console access — his teams only (U12 Girls, Junior Tennis; assistant U10). */
  consoleCoach: { email: "daniel@elite.academy", name: "Daniel Costa", role: "Coach" },
  /** Head coach (and a guardian) — the mobile app; the console opens as his teams only (coach console). */
  coach: { email: "omar@elite.academy", name: "Omar Haddad", firstName: "Omar" },
  /** Guardian (family persona) — mobile app only; the console refuses. */
  parent: { email: "sara@elite.academy", name: "Sara Al Mansoori", firstName: "Sara" },
} as const;

export type ConsolePersona = "owner" | "frontDesk" | "consoleCoach";

export const storageStatePath = (p: ConsolePersona) => `.auth/${p}.json`;
