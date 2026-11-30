import type { SecondFactor } from "#lib/auth-data";

/*
 * Which second factor a sign-in completed (spec 044; the Operator Console needs one, spec 046
 * criterion 5.3). Better Auth does not record it, so identity stamps the session row when it is
 * created (`databaseHooks.session.create.before`, better-auth.ts) from the endpoint creating it.
 * Only these endpoints mint a session after a second factor:
 *
 *   /two-factor/verify-totp         a password sign-in finished with a TOTP code
 *   /two-factor/verify-backup-code  … finished with a backup code
 *   /passkey/verify-authentication  a passkey sign-in
 *
 * Every other path records none — a password sign-in without a challenge (no 2FA, or a trusted
 * device), magic link, social, sign-up, the 2FA enable / disable re-issue, dev sign-in and
 * impersonation (a raw insert). Fail closed: an unknown path or stored value is "none".
 *
 * `email_code` is the one label that no sign-in endpoint records: the emailed step-up code
 * (step-up.ts) stamps it on a live session. It must stay readable here, or a session stamped by
 * a mailbox alone would read back as "no label but a fresh stamp", which the guards in
 * platform/service-kit/step-up.ts and realm-policy.ts would take for a proved factor. It is a mailbox proof, not
 * an enrolled factor (`secondFactorForPath` never returns it).
 */

const BY_PATH: Readonly<Record<string, SecondFactor>> = {
  "/two-factor/verify-totp": "totp",
  "/two-factor/verify-backup-code": "backup_code",
  "/passkey/verify-authentication": "passkey",
};

const FACTORS: readonly string[] = ["totp", "backup_code", "passkey", "email_code"];

/** The factor a session created by the Better Auth endpoint at `path` was signed in with. */
export function secondFactorForPath(path: string | null | undefined): SecondFactor | null {
  return path && Object.hasOwn(BY_PATH, path) ? BY_PATH[path]! : null;
}

/** A stored session value or JWT claim, read back strictly. */
export function asSecondFactor(value: unknown): SecondFactor | null {
  return typeof value === "string" && FACTORS.includes(value) ? (value as SecondFactor) : null;
}
