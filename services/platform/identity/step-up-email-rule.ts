/*
 * Who may confirm a step-up with the code mailed to their own address (identity/step-up.ts), as a
 * pure rule: no Encore, no clock, no storage, so it is unit-tested directly.
 *
 *   - Never an operator (an operator confirms with the authenticator app, a backup code or a
 *     passkey), never while a realm's second factor is due, never an authority principal: the
 *     mailbox alone never meets those (the `barred` input, step-up.ts `emailCodeBarred`).
 *   - A member with no passkey and no authenticator app: always.
 *   - A member who HAS one: only while the platform flag `identity.emailStepUpForEnrolled` is on
 *     (ACA-2901, CTO 30 Nov). Off (production), the 16 Nov rule stands: a stolen session plus the
 *     mailbox must not beat the enrolled factor.
 *   - EXCEPT the lock screen's escape (CTO ruling 30 Nov, ACA-2901 vs ACA-2765): a member whose only
 *     factor is a passkey (no authenticator app) may unlock a session that is already signed in and
 *     locked with the emailed code, whatever the flag, so an idle lock never leaves them with nothing
 *     but a passkey prompt. Unlocking only (`unlocking`: the session is locked); a step-up for a
 *     sensitive action stays under the flag. Audited, rate-limited (the send and guess limits of
 *     step-up.ts) and always told to the member (email-unlock.ts).
 *
 * Whatever it allows is stamped `email_code`, which no strong-factor action
 * (`requireFreshStrongSecondFactor`), realm or operator surface accepts.
 */

/** The platform flag: the emailed code for a member who has a passkey or an authenticator app. */
export const EMAIL_STEP_UP_FOR_ENROLLED_FLAG = "identity.emailStepUpForEnrolled";

export interface EmailStepUpFacts {
  /** The caller is a Platform Operator. */
  operator: boolean;
  /** A realm's second factor is due, or the caller is an authority principal. */
  barred: boolean;
  /** The account has a passkey or an authenticator app. */
  enrolled: boolean;
  /** The flag `identity.emailStepUpForEnrolled` was read and is on. */
  forEnrolled: boolean;
  /** The account's only factor is a passkey: it has one and no authenticator app. */
  passkeyOnly?: boolean;
  /** The caller's session is locked: this proof unlocks it (the lock screen), not a step-up. */
  unlocking?: boolean;
}

/** The lock screen's escape: a passkey-only member unlocking their own locked session. */
export function emailUnlockEscape(f: Pick<EmailStepUpFacts, "passkeyOnly" | "unlocking">): boolean {
  return f.unlocking === true && f.passkeyOnly === true;
}

/** Whether the emailed code may be sent to, and accepted from, this caller. */
export function emailStepUpAllowed(f: EmailStepUpFacts): boolean {
  if (f.operator || f.barred) return false;
  if (!f.enrolled) return true;
  // The lock screen's escape, whatever the flag (CTO ruling 30 Nov).
  if (emailUnlockEscape(f)) return true;
  return f.forEnrolled;
}

/**
 * The flag's reading from one config answer. Only an answer from the flag store counts: the
 * catalogue default (source "defaults", the store unreadable) is not a reading, so it reads off.
 */
export function emailStepUpFlagOn(answer: { on: boolean; source: string }): boolean {
  return answer.on && answer.source === "store";
}

/**
 * The server's answers on `GET /identity/me/security` (ACA-2901 f3; CTO ruling 30 Nov: the choice
 * lists exactly what the server will accept for this action): whether the emailed code is a way
 * this caller may use, by the same rule as the step-up endpoints. `unlocking` picks the action:
 * true for the lock screen (`emailCodeUnlock`), false for a "Confirm it's you" (`emailCode`). The
 * flag is read only when it can change the answer (an enrolled member who is not barred and not on
 * the lock screen's escape). Never true for an operator. Every app lists "Code by email" only when
 * the answer for its action is true.
 */
export async function emailCodeOffered(
  f: Omit<EmailStepUpFacts, "forEnrolled">,
  readFlag: () => Promise<boolean>,
): Promise<boolean> {
  if (f.operator || f.barred) return false;
  if (!f.enrolled) return true;
  if (emailUnlockEscape(f)) return true;
  return emailStepUpAllowed({ ...f, forEnrolled: await readFlag() });
}
