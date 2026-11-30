import type { SignInMethod } from "@academorix/domain";

import { signInMethodForPath } from "../../sign_in/functions/sign-in-method.function";

/*
 * An organization that requires single sign-on (CTO ruling, 28 Nov 2026; board OrgSignInPolicy,
 * "Addresses at … must use single sign-on" and "Owners keep a passkey if Entra is down"). Pure, so
 * every rule is tested on its own (org-sso-rule.test.ts); the session create hook applies it
 * (org-sso-sign-in.ts).
 *
 * For a member of such an organization every session create is REFUSED BY DEFAULT. Only this
 * allow-list gets through (security review r5: a path the rule didn't list used to pass, so
 * `/verify-email`'s automatic sign-in gave a new member a full session without single sign-on):
 *
 *   - `/sso/redeem`, the organization's single sign-on itself;
 *   - its owner's break-glass passkey (`/passkey/verify-authentication`), so a problem at the
 *     company's identity provider never locks the organization out. Only a passkey and only an
 *     owner: an owner's password or email code is refused like anyone's, an admin or a viewer has
 *     no break-glass, and someone in two such organizations needs the right in each;
 *   - a DERIVED session, one that only extends a session the person already holds, and only when
 *     that prior session is live, theirs and not an impersonation (checked by the hook against the
 *     database, never taken from the request):
 *       desktop exchange   desktop-sign-in.ts marks its create (the browser session it came from,
 *                          proven by the one-time code, PKCE verifier and state);
 *       session re-issue   Better Auth's two-step verification enable / disable and the enrolment
 *                          confirm (`/two-factor/enable`, `/two-factor/disable`, `/two-factor/verify-*`)
 *                          replace the request's own session with a new one. The same verify paths
 *                          with no session are the sign-in second step, which only follows a
 *                          password or phone first step: judged as a password, so refused.
 *
 * Anything else (a password, an email link or code, Google, Apple, UAE PASS, a phone code,
 * `/verify-email`, a sign-up, a password change's new session, an unknown or new path, or a create
 * with no path at all) is refused for such a member. Someone in no such organization is unchanged.
 *
 * The console hand-off, a realm host's child session and a support impersonation never reach this
 * rule: they insert their session row directly from an existing live session (console-handoff-
 * redeem.ts, custom-host-sign-in.ts, impersonation.ts), so Better Auth's hook doesn't run.
 */

/** A derived create a piece of identity's own code marks (never anything the request says). */
export type OrgSsoDerivedVia = "desktop_exchange";

/** Better Auth paths that only re-issue the request's own session (see the header). */
const REISSUE_PATHS: ReadonlySet<string> = new Set([
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/verify-totp",
  "/two-factor/verify-otp",
  "/two-factor/verify-backup-code",
]);

/** What the hook knows about a session create. */
export interface OrgSsoCreate {
  /** The Better Auth endpoint making it (`ctx.path`), or none outside an endpoint. */
  path: string | null | undefined;
  /** Identity's own mark for a derived create (desktop-sign-in.ts), or null. */
  derived: OrgSsoDerivedVia | null;
  /** The prior session it extends is live, the same person's and not an impersonation. */
  priorSession: boolean;
}

/** A session create as this rule sees it. */
export type OrgSsoAttempt =
  | { kind: "sso" }
  /** A way in: a recorded method, or `other` for every path the allow-list doesn't name. */
  | { kind: "sign_in"; method: SignInMethod | "other" }
  | { kind: "derived"; via: OrgSsoDerivedVia | "session_reissue"; priorSession: boolean };

/** Classify a session create (pure). */
export function orgSsoAttemptOf(create: OrgSsoCreate): OrgSsoAttempt {
  if (create.derived)
    return { kind: "derived", via: create.derived, priorSession: create.priorSession };
  if (create.path && REISSUE_PATHS.has(create.path) && create.priorSession)
    return { kind: "derived", via: "session_reissue", priorSession: true };
  const method = signInMethodForPath(create.path);
  if (method === "sso") return { kind: "sso" };
  return { kind: "sign_in", method: method ?? "other" };
}

/** Whether a create on `path` may lean on the request's own session (a re-issue path). */
export const isReissuePath = (path: string | null | undefined): boolean =>
  !!path && REISSUE_PATHS.has(path);

/** The word a record keeps for an attempt: the method, the derived way, or `sso`. */
export function orgSsoAttemptLabel(attempt: OrgSsoAttempt): string {
  if (attempt.kind === "sso") return "sso";
  return attempt.kind === "derived" ? attempt.via : attempt.method;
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

/** The verdict on a session create by someone with these memberships. */
export function orgSsoVerdict(
  attempt: OrgSsoAttempt,
  memberships: readonly OrgSsoMembership[],
): OrgSsoVerdict {
  if (attempt.kind === "sso") return { kind: "allow" };
  const strict = memberships
    .filter((m) => m.ssoRequired)
    .sort((a, b) => a.accountId.localeCompare(b.accountId));
  const first = strict[0];
  if (!first) return { kind: "allow" };
  if (attempt.kind === "derived")
    return attempt.priorSession
      ? { kind: "allow" }
      : { kind: "refuse", accountId: first.accountId, name: first.name };
  const blocker = strict.find((m) => !(attempt.method === "passkey" && m.role === "owner"));
  if (blocker) return { kind: "refuse", accountId: blocker.accountId, name: blocker.name };
  return { kind: "break_glass", accountIds: strict.map((m) => m.accountId) };
}
