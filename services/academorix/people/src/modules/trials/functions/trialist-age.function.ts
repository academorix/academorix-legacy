// Academorix file contract:
// Purpose: One readable age for a trialist, so a corrupted birth date never crashes the whole board (ACA-3021), and the age the consent rules read, which fails closed (R6).
// Boundary: what trialist-age declares and nothing the rest of the trials module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { ageOn } from "@academorix/domain";

/*
 * `ageOn` answers NaN for a birth date it can't read (a corrupted row). NaN is not a number on the
 * wire: `trialBoard` and `trialVideoContext` answered "internal error" for the whole list because
 * of one trialist (ACA-3021). Every age rule in the domain already reads an unknown age as a
 * child's (`guardianDecides`: `!(age >= 18)`), so an unreadable date reads as 0 here: the trialist
 * shows as a child and the rest of the board still loads.
 *
 * The video consent rules never read that 0 (R6, ACA-2584; twin of main hotfix #4, 2a494e4a73):
 * they read `trialistConsentAgeOn`, which keeps an unreadable age unreadable (NaN), so it fits
 * neither giver (`trialVideoConsentGiverError`): no yes is taken and none counts until the birth
 * date is fixed (a paper form on file is asked again: blurred, kept, never deleted for it). A
 * refusal is still recorded. That NaN never goes on the wire: only the consent rules see it.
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

/**
 * The trialist's age on `now` for the video consent rules only: whole years, or NaN when the date
 * of birth is missing or can't be read, so the age FAILS CLOSED (`trialVideoConsentGiverError`
 * fits neither giver). Never sent on the wire; show `trialistAgeOn` instead.
 */
export function trialistConsentAgeOn(dateOfBirth: string | null | undefined, now: Date): number {
  if (!dateOfBirth) return Number.NaN;
  return ageOn(dateOfBirth, now);
}
