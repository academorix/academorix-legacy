/*
 * The demo world's people (services/platform/service-kit/seed/demo-accounts.ts). Emails only — the password is
 * never in the repo: it is ACADEMORIX_DEMO_PASSWORD from the shell (see env.ts). A test that
 * needs a person who is not seeded says so in apps/academorix/docs/src/internal/runbooks/TESTING.md ("Seed gaps") instead of
 * inventing one.
 */

export interface LivePerson {
  email: string;
  name: string;
  firstName: string;
}

const person = (email: string, name: string): LivePerson => ({
  email,
  name,
  firstName: name.split(" ")[0] ?? name,
});

/** Console (web) personas — staff. */
export const staff = {
  /** Academy owner; also the Designated Safeguarding Lead (the only DSL grant in the seed). */
  owner: person("reem@elite.academy", "Reem Aziz"),
  frontDesk: person("hessa@elite.academy", "Hessa Al Suwaidi"),
  medical: person("noor@elite.academy", "Dr Noor Khalil"),
  /** Coach with console access to his teams only (U12 Girls, Junior Tennis; assistant U10 Boys). */
  coach: person("daniel@elite.academy", "Daniel Costa"),
} as const;

/** Mobile-app personas — families, athletes, head coaches. The console refuses them. */
export const app = {
  parent: person("sara@elite.academy", "Sara Al Mansoori"),
  coPayer: person("khalid@elite.academy", "Khalid Al Mansoori"),
  headCoach: person("omar@elite.academy", "Omar Haddad"),
  swimCoach: person("lina@elite.academy", "Lina Park"),
  athlete: person("zain@student.elite.academy", "Zain Rahman"),
} as const;

export type LiveStaffKey = keyof typeof staff;

export const ELITE = "Elite Sports Academy";
export const ACE = "Ace Tennis Club";

/** Children of the Al Mansoori household in the demo world. */
export const AL_MANSOORI_CHILDREN = ["Adam Al Mansoori", "Layla Al Mansoori"] as const;

export const livePersonaState = (key: LiveStaffKey): string => `.auth/live-${key}.json`;
