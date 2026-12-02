import { AsyncLocalStorage } from "node:async_hooks";

import { normalizeEmail } from "@academorix/identity";

import { signupInviteOnly } from "../actions/signup-policy.action";
import { db } from "../../../infra/database";
import { addressHeld } from "../../identity/actions/email-change-store";

/*
 * Invite-only sign-up (ACA-2135): the Ops-global setting `signup.inviteOnly` (./settings.ts), OFF by
 * default, so a visitor may create an account. While it is ON (outside a local / test sandbox, see
 * ./signup-policy.ts) an account is created only by an invitation (staff / guardian invites
 * create the user server-side through `POST /internal/identity/users`, which runs under
 * `withSignupAllowed`), never by a visitor. Sign-in for an existing account is unaffected.
 */

export const SIGNUP_CLOSED_MESSAGE =
  "Sign-up is by invitation only. Ask your academy for an invite, or contact Academorix.";

const allowed = new AsyncLocalStorage<true>();

/** Is a new account allowed right now? Sign-up open (the setting off), or inside `withSignupAllowed`. */
export async function signupAllowed(): Promise<boolean> {
  if (allowed.getStore() === true) return true;
  return !(await signupInviteOnly());
}

/**
 * Run an invitation's own account creation (internal endpoints only). Scoped to the awaited
 * call's async context, so a concurrent public sign-up never inherits it.
 */
export function withSignupAllowed<T>(fn: () => Promise<T>): Promise<T> {
  return allowed.run(true, fn);
}

/**
 * Does an account exist for this address? (Never exposed to a caller.) An address held for an
 * account's undo (ACA-2771, email-change-store.ts) counts as one: no new account may take it.
 */
export async function accountExists(email: string): Promise<boolean> {
  const row = await db.queryRow<{ id: string }>`
    SELECT id FROM "user" WHERE email = ${normalizeEmail(email)}`;
  return !!row || (await addressHeld(email));
}

/** Does a VERIFIED account exist for this address (or is it held for an account's undo)? (Never exposed.) */
export async function verifiedAccountExists(email: string): Promise<boolean> {
  const row = await db.queryRow<{ id: string }>`
    SELECT id FROM "user" WHERE email = ${normalizeEmail(email)} AND "emailVerified"`;
  return !!row || (await addressHeld(email));
}
