/*
 * A guardian helps a minor back into their own login (ACA-2776): identity's pure rules. The guardian
 * side (an active guardian of THIS child, parental authority, under 18, step-up) is people's
 * (`own-login-help.ts`); identity checks what only it can see: the caller acts as themself, and the
 * account is an athlete's own login used nowhere else, so a guardian can never end the sessions or
 * remove the passkeys of an account that is also staff here, a member of another academy, on the
 * Ops roster or an Oversight official (those recover through the academy's owners or Academorix
 * support, ACA-2767 / ACA-2707).
 *
 * Threat model (HIGH, children's data):
 *   - a guardian (or a stolen guardian session) takes over the child's login: the new sign-in
 *     invite goes only to the address or the VERIFIED number the athlete's own account already
 *     holds, which the guardian must type to confirm (`loginHelpTargetMatches`); a new address is
 *     never set here, so the guardian never sees or sets a credential, and nothing changes when
 *     the typed value is not the account's (`not_on_record`, refused before any write);
 *   - a guardian reaches beyond the child's login (a coach who is also 16, another academy's
 *     member, an operator): refused as `account_wide`, before any write;
 *   - an operator in a support session, an API key, a read-only or purpose-bound token acts for
 *     the guardian: refused as `not_allowed` (the guardian's own act only);
 *   - a replayed or raced help: the account row is locked, the deletes are idempotent, and the
 *     security event is written in the same transaction (never a change unrecorded);
 *   - a probe of other accounts by id: an unknown id answers `not_found`, the same as an account
 *     with no athlete login here (people calls this only after its own guardian check).
 */

import type { LoginHelpChannel } from "@academorix/domain";

export type AthleteHelpRefusal = "not_allowed" | "not_found" | "account_wide" | "not_on_record";

export type AthleteHelpVerdict = { ok: true } | { ok: false; refusal: AthleteHelpRefusal };

/** The caller from AuthData alone: the guardian themself, in their own full session. */
export function helpCallerVerdict(c: {
  method: string | undefined;
  readOnly: boolean;
  actingFor: boolean;
  purpose: boolean;
  callerId: string;
  targetId: string;
}): AthleteHelpVerdict {
  if (c.method === "api_key" || c.readOnly || c.actingFor || c.purpose)
    return { ok: false, refusal: "not_allowed" };
  if (c.callerId === c.targetId) return { ok: false, refusal: "not_allowed" };
  return { ok: true };
}

/** One of the account's memberships that is not `left`. */
export interface HelpMembershipFact {
  /** The membership's academy is the caller's active one. */
  here: boolean;
  personas: readonly string[];
}

/**
 * The account is an athlete's own login and nothing more: every membership it holds is in the
 * caller's academy and only as an athlete, it holds no staff grant there, and it is neither on the Ops
 * roster nor an Oversight official. A roster that could not be read counts as on it (fails closed).
 */
export function helpTargetVerdict(t: {
  memberships: readonly HelpMembershipFact[];
  staff: boolean;
  operator: boolean | "unknown";
  authority: boolean;
}): AthleteHelpVerdict {
  const elsewhere = t.memberships.some((m) => !m.here || m.personas.some((p) => p !== "athlete"));
  if (elsewhere || t.staff || t.operator !== false || t.authority)
    return { ok: false, refusal: "account_wide" };
  return { ok: true };
}

/** The security event's details: counts and words only (security-events-store.ts cleans them too). */
export function helpDetails(r: {
  sessionsEnded: number;
  passkeysRemoved: number;
  channel: LoginHelpChannel | null;
}): Record<string, string | number> {
  return {
    sessions: r.sessionsEnded,
    passkeys: r.passkeysRemoved,
    invite: r.channel ?? "none",
  };
}
