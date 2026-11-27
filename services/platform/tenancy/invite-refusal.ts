import { stableCodeIn } from "@academorix/domain";

/** The codes `redeemAcademyInvite` answers with when a code can't be used (bad shape, used, expired, revoked, other address). */
export const INVITE_REFUSAL_CODES: readonly string[] = [
  "tenancy_invite_required_message",
  "tenancy_invite_refused_message",
];

/**
 * Pure: is this the coded refusal of an invite code? Only these may be ignored while sign-up is
 * open (nobody needs the code); a database or network failure is something else and must fail the
 * sign-up, so the founder retries and the academy is not founded without its founding grant.
 * Reads the error's coded details only (an `APIError` made by `coded.*`), no Encore runtime.
 */
export function isInviteRefusal(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const code = stableCodeIn((e as { details?: unknown }).details);
  return code !== undefined && INVITE_REFUSAL_CODES.includes(code);
}
