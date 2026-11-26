/*
 * Where turning on an authenticator app starts, for every app (Ops and the console, ACA-2432).
 * Identity's two-factor plugin runs with `allowPasswordless`: an account with no password (it
 * signs in with a passkey, an emailed code or a link) starts enrolment without one, and an account
 * that has a password re-proves it. The server is the judge either way; this only decides whether
 * to ask for the password first, from the server's own answer (`GET /identity/me/security`
 * `hasPassword`). An unknown answer asks, and the server refuses a missing password anyway.
 */
export function twoFactorEnrolStart(
  hasPassword: boolean | null | undefined,
): "password" | "direct" {
  return hasPassword === false ? "direct" : "password";
}
