/**
 * @file staff-standing.ts
 * @description Staff under 18 and volunteers (ACA-1372, CTO ruling 27 Nov, final 2 Dec): they pass
 * the same credential and background-check gate as staff, are never the only adult in charge of a
 * session, and never see medical, safeguarding or payroll data.
 *
 * Purpose: the pure half of the rule. The safety service stores each staff member's standing
 * (`staff_standing`), iam strips the limited permissions from their grants
 * (`platform/service-kit/staff-limits.ts`), scheduling refuses a session left without an adult in
 * charge, and safety refuses to start one.
 * Boundary: pure; no I/O. A date of birth is never kept: only the day the person turns 18.
 * Governing contract: Linear ACA-1372.
 */
import type { IsoDate } from "../ids";
import { REQUIRED_CREDENTIALS, type CredentialKind } from "./credentials";

/** A staff member's standing as recorded by the academy (no record = an adult employee). */
export interface StaffStanding {
  /** Works for the academy as a volunteer (unpaid, not employed). */
  volunteer: boolean;
  /** The day the person turns 18 (never the date of birth); null once recorded as an adult. */
  adultOn: IsoDate | null;
}

/** The standing of a staff member with no record: an adult employee. */
export const ADULT_EMPLOYEE: StaffStanding = { volunteer: false, adultOn: null };

/**
 * The day someone born on `dateOfBirth` turns 18: the same month and day 18 years on, or 1 March
 * for a 29 February birthday in a year that has none.
 */
export function adultOnFrom(dateOfBirth: IsoDate): IsoDate {
  const [y, m, d] = dateOfBirth.split("-").map(Number) as [number, number, number];
  const on = new Date(Date.UTC(y + 18, m - 1, d));
  // Date.UTC rolls 29 Feb over to 1 Mar in a common year, which is the rule we want.
  return on.toISOString().slice(0, 10);
}

/**
 * The stored `adultOn` for a date of birth: the 18th birthday while it is still ahead on `today`,
 * else null (an adult needs no date kept).
 */
export function adultOnToKeep(dateOfBirth: IsoDate, today: IsoDate): IsoDate | null {
  const on = adultOnFrom(dateOfBirth);
  return today < on ? on : null;
}

/** Under 18 on `today` (a standing with no 18th birthday ahead is an adult). */
export function isUnder18(s: StaffStanding | undefined, today: IsoDate): boolean {
  return !!s?.adultOn && today < s.adultOn;
}

/**
 * Whether the ruling limits this person on `today`: a volunteer, or under 18. A limited person
 * never sees medical, safeguarding or payroll data and is never the only one in charge.
 */
export function isLimitedStaff(s: StaffStanding | undefined, today: IsoDate): boolean {
  return !!s && (s.volunteer || isUnder18(s, today));
}

/** May this person be the adult in charge of a session on `today`? (an adult employee) */
export function canBeInCharge(s: StaffStanding | undefined, today: IsoDate): boolean {
  return !isLimitedStaff(s, today);
}

/**
 * The credentials a staff member must hold to be assigned. The same list for everyone: under 18
 * and volunteers pass the same gate as staff. There is no exemption path, so the standing is
 * deliberately not read here; a test pins that.
 */
export function requiredCredentialsFor(
  _standing: StaffStanding | undefined,
): readonly CredentialKind[] {
  return REQUIRED_CREDENTIALS;
}

/** The wording when a session would be left without an adult in charge. */
export const NO_ADULT_IN_CHARGE_MESSAGE =
  "A member of staff aged 18 or over who is not a volunteer must be in charge of this session";

export interface InChargeCheck {
  ok: boolean;
  message: string | null;
}

/**
 * Whether a session's staff include someone who may be in charge: at least one of `staffIds` is an
 * adult employee on `today`. An empty list is not judged here (a session needs a coach first).
 */
export function checkAdultInCharge(
  staffIds: readonly string[],
  standingOf: (staffId: string) => StaffStanding | undefined,
  today: IsoDate,
): InChargeCheck {
  if (staffIds.length === 0) return { ok: true, message: null };
  const ok = staffIds.some((id) => canBeInCharge(standingOf(id), today));
  return { ok, message: ok ? null : NO_ADULT_IN_CHARGE_MESSAGE };
}
