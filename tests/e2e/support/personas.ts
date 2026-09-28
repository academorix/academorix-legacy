/**
 * The demo accounts the console fixture world ships (packages/api/src/fixtures/world.ts).
 * Any password signs a demo account in; no real credential is involved.
 */
export const personas = {
  /** Academy owner — every console module, and the Designated Safeguarding Lead. */
  owner: { email: "reem@elite.academy", name: "Reem Aziz", role: "Owner" },
  /** Front desk — reception, read-only on structure/seasons, no safeguarding cases. */
  frontDesk: { email: "hessa@elite.academy", name: "Hessa Al Suwaidi", role: "Front desk" },
  /** Head coach (and a parent) — mobile app only; the console refuses. */
  coach: { email: "omar@elite.academy", name: "Omar Haddad", firstName: "Omar" },
  /** Parent — mobile app only; the console refuses. */
  parent: { email: "sara@elite.academy", name: "Sara Al Mansoori", firstName: "Sara" },
} as const;

export type ConsolePersona = "owner" | "frontDesk";

export const storageStatePath = (p: ConsolePersona) => `.auth/${p}.json`;
