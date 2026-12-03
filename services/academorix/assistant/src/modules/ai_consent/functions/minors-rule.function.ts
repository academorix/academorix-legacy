/**
 * DPIA C10, pure. Decides whether the minor AI rules (no Academorix AI) apply to a caller, and
 * fails closed (ACA-4051, CTO ruling 3 Dec):
 *
 * - a known age (the caller's own athlete record's date of birth) of 18 or over → adult rules;
 * - a known age under 18 → minor rules;
 * - an age that can't be read (NaN, from an unparseable date) → minor rules (review F12);
 * - no athlete record (`null`) while the caller holds an athlete grant: the age is unknown, so
 *   → minor rules. Only a caller with no athlete grant and no athlete record (staff, guardians)
 *   is not an athlete at all, and keeps the adult rules.
 *
 * `athleteGrant` is required on purpose: every caller states whether the asker holds an athlete
 * grant, so no call site can fall back to the adult rules by leaving it out.
 */
export const isMinorAthlete = (age: number | null, athleteGrant: boolean): boolean =>
  age === null ? athleteGrant : !(age >= 18);

/** Whether the caller holds an athlete grant (from the server's AuthData, never the client). */
export const holdsAthleteGrant = (
  grants: readonly { role?: string | null }[] | null | undefined,
): boolean => (grants ?? []).some((g) => g.role === "athlete");

/** The refusal an athlete under 18 gets from every AI entry point (minors.ts). */
export const MINOR_AI_OFF = "Academorix AI is not available for athletes under 18";
