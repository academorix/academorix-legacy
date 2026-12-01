import { consoleOrigin } from "./invites.function.ts";

/*
 * Who may use Ops, from the server's answer (`GET /support/session`, ADR-0015). The page only
 * presents it: the roster and second-factor checks stay on the server, which refuses every
 * operator route regardless of what this says.
 */

export interface SupportSessionLike {
  operator: boolean;
  operatorFactor: boolean;
  actingFor?: unknown;
  /** The operator session policy's answer; absent from an older server (= active). */
  operatorSession?: { state: string } | null;
}

/**
 * `not_operator`: not on the roster (or inside a support session); `factor_required`: on it, but
 * this sign-in did not use a passkey or two-step verification; `locked`: the operator session
 * sat idle past its timeout (or was locked) and wants the second factor again; `expired`: it
 * passed the operator maximum age, so the only way on is a new sign-in; `enrol_more` (ACA-2764):
 * the factor was proved, but the account has only one second factor or no unused backup codes,
 * and Ops opens only with two factors plus codes, so the gate asks for what is missing.
 */
export type Access =
  | "ready"
  | "not_operator"
  | "factor_required"
  | "enrol_more"
  | "locked"
  | "expired";

export function accessOf(session: SupportSessionLike | null | undefined): Access {
  const operator = session?.operator === true && !session.actingFor;
  if (!operator) return "not_operator";
  if (session?.operatorFactor !== true) return "factor_required";
  const state = session.operatorSession?.state ?? "active";
  if (state === "active") return "ready";
  if (state === "enrol") return "enrol_more";
  // A state this build doesn't know is treated like the stricter one the server would refuse.
  return state === "idle" ? "locked" : "expired";
}

/** The console's account security page, where a passkey or two-step verification is turned on. */
export function securityLink(opsHostname: string): string | null {
  const origin = consoleOrigin(opsHostname);
  return origin ? `${origin}/me/security` : null;
}

/** How the last session in this tab ended, for the sign-in notice. */
export type SessionEnd = "expired" | "signed_out" | null;

/**
 * The sign-in screen's notice: a session that was live in this tab and is gone is "expired"
 * unless the person signed out themselves.
 */
export function sessionEnd(input: { wasSignedIn: boolean; signedOutByUser: boolean }): SessionEnd {
  if (input.signedOutByUser) return "signed_out";
  return input.wasSignedIn ? "expired" : null;
}
