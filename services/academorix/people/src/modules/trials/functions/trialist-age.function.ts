// Academorix file contract:
// Purpose: One readable age for a trialist, so a corrupted birth date never crashes the whole board (ACA-3021).
// Boundary: what trialist-age declares and nothing the rest of the trials module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { ageOn } from "@academorix/domain";

/*
 * `ageOn` answers NaN for a birth date it can't read (a corrupted row). NaN is not a number on the
 * wire: `trialBoard` and `trialVideoContext` answered "internal error" for the whole list because
 * of one trialist (ACA-3021). Every age rule in the domain already reads an unknown age as a
 * child's (`guardianDecides`: `!(age >= 18)`), so an unreadable date reads as 0 here: the trialist
 * shows as a child, the guardian decides, and the rest of the board still loads.
 */

/** The age shown for a birth date that can't be read (a child's, as every age rule reads it). */
export const UNREADABLE_TRIALIST_AGE = 0;

/**
 * The trialist's age on `now`: whole years, or `UNREADABLE_TRIALIST_AGE` when the date of birth is
 * missing or can't be read. Never NaN, so it is always safe to send.
 */
export function trialistAgeOn(dateOfBirth: string | null | undefined, now: Date): number {
  if (!dateOfBirth) return UNREADABLE_TRIALIST_AGE;
  const age = ageOn(dateOfBirth, now);
  return Number.isFinite(age) ? age : UNREADABLE_TRIALIST_AGE;
}
