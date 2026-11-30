/*
 * Who may confirm a step-up with the code mailed to their own address (identity/step-up.ts), as a
 * pure rule: no Encore, no clock, no storage, so it is unit-tested directly.
 *
 *   - Never an operator (an operator confirms with the authenticator app, a backup code or a
 *     passkey), never while a realm's second factor is due, never an authority principal: the
 *     mailbox alone never meets those (the `barred` input, step-up.ts `emailCodeBarred`).
 *   - A member with no passkey and no authenticator app: always.
 *   - A member who HAS one: only while the platform flag `identity.emailStepUpForEnrolled` is on
 *     (ACA-2901, CTO 30 Nov: the lock screen and every "Confirm it's you" always offer the emailed
 *     code, so an idle lock never leaves a member with nothing but a passkey prompt). Off, the
 *     16 Nov rule stands: a stolen session plus the mailbox must not beat the enrolled factor.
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
}

/** Whether the emailed code may be sent to, and accepted from, this caller. */
export function emailStepUpAllowed(f: EmailStepUpFacts): boolean {
  if (f.operator || f.barred) return false;
  return !f.enrolled || f.forEnrolled;
}

/**
 * The flag's reading from one config answer. Only an answer from the flag store counts: the
 * catalogue default (source "defaults", the store unreadable) is not a reading, so it reads off.
 */
export function emailStepUpFlagOn(answer: { on: boolean; source: string }): boolean {
  return answer.on && answer.source === "store";
}
