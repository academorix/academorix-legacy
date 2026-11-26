import { AsyncLocalStorage } from "node:async_hooks";

import { normalizeEmail } from "@academorix/identity";

import { envConfig } from "../../lib/env-config";
import { db } from "./db";

/*
 * Sign-up gate. `envConfig().signupOpen` is true in every environment (owner decision, 23 Nov,
 * ACA-2170): a visitor can create an account, subject to the sign-up rate limits. Were it false
 * (invite-only), an account would be created only by an invitation (staff / guardian invites
 * create the user server-side through `POST /internal/identity/users`, which runs under
 * `withSignupAllowed`, so invites work in both modes). Sign-in for an existing account is
 * unaffected.
 */

export const SIGNUP_CLOSED_MESSAGE =
  "Sign-up is by invitation only. Ask your academy for an invite, or contact Academorix.";

const allowed = new AsyncLocalStorage<true>();

/** Is a new account allowed right now? Open (local / test), or inside `withSignupAllowed`. */
export function signupAllowed(): boolean {
  return envConfig().signupOpen || allowed.getStore() === true;
}

/**
 * Run an invitation's own account creation (internal endpoints only). Scoped to the awaited
 * call's async context, so a concurrent public sign-up never inherits it.
 */
export function withSignupAllowed<T>(fn: () => Promise<T>): Promise<T> {
  return allowed.run(true, fn);
}

/** Does an account exist for this address? (Never exposed to a caller.) */
export async function accountExists(email: string): Promise<boolean> {
  const row = await db.queryRow<{ id: string }>`
    SELECT id FROM "user" WHERE email = ${normalizeEmail(email)}`;
  return !!row;
}

/** Does a VERIFIED account exist for this address? (Never exposed to a caller.) */
export async function verifiedAccountExists(email: string): Promise<boolean> {
  const row = await db.queryRow<{ id: string }>`
    SELECT id FROM "user" WHERE email = ${normalizeEmail(email)} AND "emailVerified"`;
  return !!row;
}
