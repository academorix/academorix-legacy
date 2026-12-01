import { isApiError } from "@academorix/api";

/**
 * Two decisions of the invite screen (`src/app/join/[token].tsx`), pure so they are unit-tested.
 * No React or native import.
 */

/**
 * Verdict F13: what a failed invite preview says. "This invitation is not valid" only when the
 * server says so: it answers an unknown, expired, revoked or used token with `not_found`, a
 * malformed one with `invalid_argument`, and a refusal with `permission_denied` /
 * `unauthenticated`. Anything else (no connection, a timeout, a
 * server error, a switched-off service) is not a verdict on the invitation: the shared
 * "Couldn't load this invitation" state with Try again.
 */
export type InvitePreviewFailure = "invalid" | "retry";

export function invitePreviewFailure(error: unknown, online: boolean): InvitePreviewFailure {
  if (!online) return "retry";
  const verdict = [
    "invalid_argument",
    "not_found",
    "permission_denied",
    "unauthenticated",
  ] as const;
  return verdict.some((code) => isApiError(error, code)) ? "invalid" : "retry";
}

/**
 * Verdict F14: an invitation for an adult athlete's own profile (`kind: "athlete_self"`) is
 * accepted only with the date of birth: the server (`services/academorix/academy/people/src/modules/family_invites/actions/invites.action.ts`) answers
 * `people_enter_your_date_of_birth` without it and compares it with the athlete's record. The
 * accept input already carries `dateOfBirth`; the screen asks for it and sends it. A guardian's
 * invitation never sends one.
 */
export interface AcceptPlan {
  /** The screen shows the date-of-birth field. */
  needsDateOfBirth: boolean;
  /** The accept button may be pressed. */
  canAccept: boolean;
  /** The extra accept input (`dateOfBirth`), only for an athlete's own invitation. */
  extra: { dateOfBirth: string } | Record<string, never>;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function acceptPlan(kind: string, dateOfBirth: string | null | undefined): AcceptPlan {
  if (kind !== "athlete_self") return { needsDateOfBirth: false, canAccept: true, extra: {} };
  const dob = dateOfBirth && ISO_DAY.test(dateOfBirth) ? dateOfBirth : null;
  return dob
    ? { needsDateOfBirth: true, canAccept: true, extra: { dateOfBirth: dob } }
    : { needsDateOfBirth: true, canAccept: false, extra: {} };
}
