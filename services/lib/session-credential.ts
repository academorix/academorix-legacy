/*
 * The session credential an answer carries after the caller's token was replaced (ACA-2769), shared
 * by identity (which rotates the token) and the services whose endpoints make identity rotate it on
 * the caller's behalf (tenancy's academy founding, which enters the new academy).
 *
 * Pure: no Encore import, so the rules here are tested without a running app.
 *
 *   NO_ROTATION_COOKIE   the `Set-Cookie` an answer sends when no session cookie is set (another
 *                        name, already expired), so the header is always present
 *   credentialOf(answer) only the credential of an answer that may have rotated the token: the
 *                        `Set-Cookie` and a bearer app's `sessionToken`, never anything else of it
 */

/** The `Set-Cookie` sent when no session cookie is set: another name, already expired. */
export const NO_ROTATION_COOKIE =
  "academorix-rotation-none=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax";

/** What an answer that may have replaced the caller's token passes on to the client. */
export interface SessionCredential {
  /** The new session cookie, or `NO_ROTATION_COOKIE` when none is set. Always present. */
  setCookie: string;
  /** A bearer app's new session token; absent for a cookie session or when nothing rotated. */
  sessionToken?: string;
}

/**
 * The credential of an answer that may have rotated the caller's token (identity's switch-tenant,
 * step-up or rotation answer), or the no-rotation credential when there is no answer (the call was
 * not made, or failed). Only the two credential fields are taken, so the rest of the answer never
 * travels on with the token.
 *
 * @param answer - the rotating answer, or null when no rotation was asked for or it failed
 * @returns the `Set-Cookie` (always) and the bearer app's `sessionToken` (only when one was issued)
 */
export function credentialOf(
  answer: { setCookie?: string; sessionToken?: string } | null | undefined,
): SessionCredential {
  const setCookie = answer?.setCookie || NO_ROTATION_COOKIE;
  const token = answer?.sessionToken;
  return typeof token === "string" && token.length > 0
    ? { setCookie, sessionToken: token }
    : { setCookie };
}
