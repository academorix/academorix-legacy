import type { SignInMethod } from "@academorix/domain";

import { signInMethodForPath } from "./sign-in-method";

/*
 * An organization that requires single sign-on (CTO ruling, 28 Nov 2026; board OrgSignInPolicy,
 * "Addresses at … must use single sign-on" and "Owners keep a passkey if Entra is down"). Pure, so
 * every rule is tested on its own (org-sso-rule.test.ts); the session create hook applies it
 * (org-sso-sign-in.ts):
 *
 *   - a member of such an organization signs in ONLY through single sign-on: a passkey, a
 *     password, an email link or code, Google, Apple, UAE PASS and a phone code are refused;
 *   - its owner keeps exactly one break-glass way in, a passkey, so a problem at the company's
 *     identity provider never locks the organization out. Only a passkey: an owner's password or
 *     email code is refused like anyone's. An admin or a viewer has no break-glass;
 *   - someone in two such organizations needs the break-glass right in each: an owner of one and
 *     an admin of the other is refused (the admin's organization is named);
 *   - an organization that does not require single sign-on changes nothing.
 *
 * A session that is not a sign-in (re-issued by a settings change, a realm host's child session,
 * the desktop app's exchange of an existing session) carries no method and is left alone: the
 * session it came from was judged when it was made.
 */

/** How a session was made, as this rule sees it: a method, a sign-in we don't record, or none. */
export type OrgSsoMethod = SignInMethod | "unrecorded" | null;

/**
 * Better Auth paths that sign someone in without a recorded method (sign-in-method.ts records the
 * ones a realm can require). Each is a way in that is not single sign-on.
 */
const UNRECORDED_SIGN_IN_PATHS: ReadonlySet<string> = new Set([
  // Google One Tap and the apps' native Google / Apple sign-in: an ID token posted here.
  "/sign-in/social",
  "/one-tap/callback",
  // A phone number and its password, or a code sent to the phone.
  "/sign-in/phone-number",
  "/phone-number/verify",
]);

/** The method a session create on `path` stands for. */
export function orgSsoMethodOf(path: string | null | undefined): OrgSsoMethod {
  const recorded = signInMethodForPath(path);
  if (recorded) return recorded;
  return path && UNRECORDED_SIGN_IN_PATHS.has(path) ? "unrecorded" : null;
}

export interface OrgSsoMembership {
  /** acc_… */
  accountId: string;
  name: string;
  /** owner · admin · viewer */
  role: string;
  /** The organization's policy requires single sign-on (its own or the platform floor's). */
  ssoRequired: boolean;
}

export type OrgSsoVerdict =
  | { kind: "allow" }
  /** An owner's passkey while single sign-on is required: allowed, audited, admins alerted. */
  | { kind: "break_glass"; accountIds: string[] }
  /** Refused: the organization whose single sign-on is the only way in. */
  | { kind: "refuse"; accountId: string; name: string };

/** The verdict on a sign-in made with `method` by someone with these memberships. */
export function orgSsoVerdict(
  method: OrgSsoMethod,
  memberships: readonly OrgSsoMembership[],
): OrgSsoVerdict {
  if (method === null || method === "sso") return { kind: "allow" };
  const strict = memberships
    .filter((m) => m.ssoRequired)
    .sort((a, b) => a.accountId.localeCompare(b.accountId));
  if (strict.length === 0) return { kind: "allow" };
  const blocker = strict.find((m) => !(method === "passkey" && m.role === "owner"));
  if (blocker) return { kind: "refuse", accountId: blocker.accountId, name: blocker.name };
  return { kind: "break_glass", accountIds: strict.map((m) => m.accountId) };
}
