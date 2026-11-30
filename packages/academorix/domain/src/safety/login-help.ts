/**
 * A guardian helps a minor back into their own login (ACA-2776). Pure rules only: who may ask, which
 * address or number the new sign-in invite may go to, and how the typed value is compared with the
 * one on the athlete's account. The services enforce them (people `own-login-help.ts`, identity
 * `athlete-login-help.ts`).
 *
 * The guardian never sees or sets the athlete's credentials: the invite goes only to the address or
 * the verified number the athlete's own account already holds, which the guardian types to confirm.
 * A guardian who could type a NEW address would hold the child's login (the emailed code signs in).
 */
import { HANDOVER_AGE, ageOnDay } from "./autonomy";
import type { IsoDate } from "../ids";

/** Why a guardian's help is refused (each maps to one value-free answer in the service). */
export type LoginHelpRefusal =
  /** No active guardian link of the caller reaches the athlete (answered as not found). */
  | "not_guardian"
  /** The athlete has left the academy. */
  | "not_active"
  /** The athlete is 18 or older on the academy's day, or took over at the handover. */
  | "adult"
  /** The academy recorded that this guardian holds no parental authority (custody notes). */
  | "no_parental_authority"
  /** The athlete has no login of their own yet (the own-login invite is the way in). */
  | "no_login";

export type LoginHelpVerdict = { ok: true } | { ok: false; refusal: LoginHelpRefusal };

/**
 * May this guardian help this athlete back into their login on `today` (the academy's day)? Checked
 * in this order so a stranger learns nothing (`not_guardian` first), and an unreadable date of birth
 * fails closed as an adult (never a help nobody can date).
 */
export function guardianLoginHelpVerdict(input: {
  /** The caller's own link to the athlete (`active`, `former`, …), or null for none. */
  linkStatus: string | null;
  /** The academy's record for this guardian: false only when staff marked "no parental authority". */
  parentalAuthority: boolean;
  /** The athlete's record status. */
  athleteStatus: string;
  /** The athlete's own login is linked. */
  hasLogin: boolean;
  dateOfBirth: unknown;
  today: IsoDate;
  /** The 18th-birthday handover already ran for this athlete. */
  handedOver: boolean;
}): LoginHelpVerdict {
  if (input.linkStatus !== "active") return { ok: false, refusal: "not_guardian" };
  if (input.athleteStatus === "archived" || input.athleteStatus === "left")
    return { ok: false, refusal: "not_active" };
  const age = ageOnDay(input.dateOfBirth, input.today);
  if (input.handedOver || !Number.isFinite(age) || age >= HANDOVER_AGE)
    return { ok: false, refusal: "adult" };
  if (!input.parentalAuthority) return { ok: false, refusal: "no_parental_authority" };
  if (!input.hasLogin) return { ok: false, refusal: "no_login" };
  return { ok: true };
}

/** Where the new sign-in invite goes: the athlete's address, or their verified number by text. */
export type LoginHelpChannel = "email" | "phone";

export const LOGIN_HELP_CHANNELS: readonly LoginHelpChannel[] = ["email", "phone"];

export const isLoginHelpChannel = (x: unknown): x is LoginHelpChannel =>
  x === "email" || x === "phone";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * The typed value in the form it is compared in: an address trimmed and lower-cased; a number with
 * its spaces, dots, dashes and brackets removed and a leading `00` read as `+`. Null when it is not
 * one (refused before anything is read about the athlete's account).
 */
export function normalizeLoginHelpTarget(channel: LoginHelpChannel, value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (channel === "email") {
    const v = value.trim().toLowerCase();
    return v.length <= 254 && EMAIL.test(v) ? v : null;
  }
  let v = value.replace(/[\s().-]/g, "");
  if (v.startsWith("00")) v = `+${v.slice(2)}`;
  return E164.test(v) ? v : null;
}

/**
 * Does the typed value name what the athlete's account holds? An address must equal the account's
 * address; a number must equal the account's number AND be verified (an unverified number proves
 * nothing about who holds it). Both sides are normalised first. The comparison is the service's to
 * time-equalise; this answers only yes or no.
 */
export function loginHelpTargetMatches(
  channel: LoginHelpChannel,
  typed: string,
  account: { email: string | null; phone: string | null; phoneVerified: boolean | null },
): boolean {
  const mine = normalizeLoginHelpTarget(channel, typed);
  if (!mine) return false;
  if (channel === "email") {
    const onRecord = normalizeLoginHelpTarget("email", account.email ?? "");
    return onRecord !== null && onRecord === mine;
  }
  if (account.phoneVerified !== true) return false;
  const onRecord = normalizeLoginHelpTarget("phone", account.phone ?? "");
  return onRecord !== null && onRecord === mine;
}
