/*
 * Family referral programme (row 15.25, owner decision 2026-10-11 #10): a family shares its
 * code, a new family registers with it, and once the new family qualifies (its first paid
 * invoice, or registration when the academy chooses) both families earn the reward — one month
 * free by default. Pure rules only; `services/academorix/comms/marketing/src/modules/referrals/listeners/referrals.listener.ts` stores and applies them.
 */

/** No 0 / O / 1 / I / L: a code is read aloud and typed from a screenshot. */
export const REFERRAL_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const REFERRAL_CODE_LENGTH = 8;

export type ReferralQualify = "first_payment" | "registration";
export type ReferralStatus = "pending" | "qualified";
/** A reward is earned on qualification and marked applied once staff gave the free month. */
export type ReferralRewardState = "owed" | "applied";

export interface ReferralProgramme {
  enabled: boolean;
  /** Free months each side earns (1–3). */
  rewardMonths: number;
  qualify: ReferralQualify;
}

/** Owner decision: one month free for both families after the new family's first paid month. */
export const REFERRAL_DEFAULTS: ReferralProgramme = {
  enabled: false,
  rewardMonths: 1,
  qualify: "first_payment",
};

export const REFERRAL_MAX_REWARD_MONTHS = 3;

/** A typed or pasted code → its canonical form, or null when it can't be a code. */
export function normalizeReferralCode(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = input.toUpperCase().replace(/[\s-]/g, "");
  if (s.length !== REFERRAL_CODE_LENGTH) return null;
  for (const ch of s) if (!REFERRAL_CODE_ALPHABET.includes(ch)) return null;
  return s;
}

/** A fresh random code (`random` is injectable for tests). */
export function generateReferralCode(
  random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  const bytes = random(REFERRAL_CODE_LENGTH);
  let out = "";
  // shortcut: modulo bias of 256 % 31 is negligible for an invite code, not a secret.
  for (const b of bytes) out += REFERRAL_CODE_ALPHABET[b % REFERRAL_CODE_ALPHABET.length];
  return out;
}

/** Why a code may not be used for this registration, or null when it may. */
export function referralBlocker(p: {
  programme: ReferralProgramme;
  referrerUserId: string | null;
  refereeUserIds: readonly string[];
  alreadyReferred: boolean;
}): "disabled" | "unknown_code" | "self" | "already_referred" | null {
  if (!p.programme.enabled) return "disabled";
  if (!p.referrerUserId) return "unknown_code";
  if (p.refereeUserIds.includes(p.referrerUserId)) return "self";
  if (p.alreadyReferred) return "already_referred";
  return null;
}

/** Whether this event qualifies a pending referral under the academy's rule. */
export function qualifiesOn(qualify: ReferralQualify, event: "registration" | "payment"): boolean {
  return qualify === "registration" ? true : event === "payment";
}

export function validateReferralProgramme(p: Partial<ReferralProgramme>): string | null {
  if (p.rewardMonths !== undefined) {
    if (!Number.isInteger(p.rewardMonths) || p.rewardMonths < 1)
      return "Give at least one free month";
    if (p.rewardMonths > REFERRAL_MAX_REWARD_MONTHS)
      return `Give at most ${REFERRAL_MAX_REWARD_MONTHS} free months`;
  }
  if (p.qualify !== undefined && p.qualify !== "first_payment" && p.qualify !== "registration")
    return "Choose when a referral counts";
  return null;
}
