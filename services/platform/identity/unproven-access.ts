import { db } from "./db";

/*
 * Unproven access (ACA-2170). Sign-up is open in every environment, so anyone can register an
 * address they do not own, with a password of their own. That account is unverified and cannot
 * sign in (`requireEmailVerification`), but the credential sits in the database, waiting for the
 * real owner to prove the address by some OTHER route (a magic link, an invite, a provider, an
 * operator). The rule that closes it:
 *
 *   An address that becomes verified by anything other than its own verification link keeps no
 *   credential and no session from before the proof.
 *
 * Three layers hold it:
 *   1. Migration 33's trigger on "user"."emailVerified": every false → true write purges, unless
 *      `markOwnVerification` wrote this user's one-time mark first. This is the layer that does
 *      not depend on a route, so a path nobody listed (a provider link, our own SQL) is covered.
 *   2. Better Auth's magic link verify (`revokeUnprovenAccountAccess`) purges before it verifies.
 *   3. `purgeUnprovenAccess` below, called where we know an address is being claimed by someone
 *      else while it is STILL unverified: an invite (`createUser`) or a second sign-up for it.
 */

/** Drop the password credential and every session of a user (their other links are not touched). */
export async function purgeUnprovenAccess(userUuid: string): Promise<void> {
  await db.exec`DELETE FROM "account" WHERE "userId" = ${userUuid} AND "providerId" = 'credential'`;
  await db.exec`DELETE FROM "session" WHERE "userId" = ${userUuid}`;
}

/**
 * Called by Better Auth just before it verifies an address from its own emailed link
 * (`emailVerification.beforeEmailVerification`): tell the trigger this verification is the
 * sign-up's own, so the password chosen at sign-up survives. One use, two minutes.
 */
export async function markOwnVerification(userUuid: string): Promise<void> {
  await db.exec`
    INSERT INTO email_verification_marks (user_id, expires_at)
    VALUES (${userUuid}, now() + interval '2 minutes')
    ON CONFLICT (user_id) DO UPDATE SET expires_at = EXCLUDED.expires_at`;
  await db.exec`DELETE FROM email_verification_marks WHERE expires_at < now()`;
}
