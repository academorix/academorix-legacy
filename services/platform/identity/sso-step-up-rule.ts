/*
 * The single sign-on step-up's rules (AuthRealmStates F), pure so each is tested on its own
 * (sso-step-up-rule.test.ts); sso-step-up.ts applies them.
 *
 *   who           the provider's verified answer must name the person who ASKED (the state's
 *                 `started_by`): by the subject already linked to the connection, else by an
 *                 address on one of the connection's verified domains that is that person's. A
 *                 linked subject decides on its own: a linked subject naming someone else is a
 *                 refusal even when the address would match.
 *   where back    only a path of the realm host the step-up started on (a host the realm owns,
 *                 checked when it starts); the outcome travels in the fragment, never a token.
 */

/** What the provider's answer proved, as identity reads it. */
export interface StepUpProof {
  /** The person the answer's subject is linked to on this connection (`usr_…`), if any. */
  linkedUserId: string | null;
  /** The person whose address the answer carries (`usr_…`), if any. */
  emailUserId: string | null;
  /** That address is on one of the connection's verified domains. */
  emailOnDomain: boolean;
}

/** Whether the answer confirms the person who started the step-up (and nobody else). */
export function stepUpConfirms(startedBy: string | null, proof: StepUpProof): boolean {
  if (!startedBy) return false;
  if (proof.linkedUserId) return proof.linkedUserId === startedBy;
  return proof.emailOnDomain && proof.emailUserId === startedBy;
}

const PATH = /^\/(?!\/)[A-Za-z0-9\-._~/%=&?]{0,511}$/;

/** A path of the realm host to come back to: a plain absolute path, else `/`. */
export function safeStepUpPath(raw: string | null | undefined): string {
  const path = (raw ?? "").trim().split("#")[0] ?? "";
  return PATH.test(path) && !path.includes("//") && !path.includes("\\") ? path : "/";
}

export type StepUpOutcome = "confirmed" | "failed";

/** Where the browser lands after the provider: the realm host's path, the outcome in the fragment. */
export function stepUpReturnUrl(
  host: string,
  path: string | null,
  outcome: StepUpOutcome,
  reason: string | null = null,
): string {
  const fragment = new URLSearchParams({ sso_step_up: outcome });
  if (reason) fragment.set("reason", reason);
  return `https://${host}${safeStepUpPath(path)}#${fragment.toString()}`;
}
