import { guestMayHoldRole, ORG_GUEST_SIGN_IN_METHODS, type SignInMethod } from "@academorix/domain";

import { signInMethodFor } from "../../sign_in/functions/sign-in-method.function";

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
 * Guests (owner decision, option A, FIG-88): the rule above binds the identities on the
 * organization's VERIFIED single sign-on domains. A member whose address is on none of them is a
 * guest (`isOrganizationGuest`, @academorix/domain; an organization with no verified domain has
 * none). A guest's allow-list is exactly a passkey or an email code (`ORG_GUEST_SIGN_IN_METHODS`),
 * plus a derived create with their own live prior session; single sign-on can't sign a guest in at
 * all (the provider's answer must carry an address on a verified domain). A guest found holding an
 * owner or admin role there is refused every way in (`refuse_guest_role`) and the hook flags the
 * grant: a guest never holds those roles, and tenancy refuses granting them.
 *
 * "Every way in" includes single sign-on (auth realm r2): the guest-role check runs BEFORE the
 * single sign-on allow. `sso_domains` is unique per domain, so a guest of strict organization A
 * whose address is on a domain another realm verified (organization B, an academy, an authority)
 * can sign in through that realm's connection; that create is still refused while they hold A's
 * owner or admin role, and the grant is flagged like any other.
 *
 * Academy-level roles (CTO ruling c, 28 Nov 2026): in an academy of an organization that requires
 * single sign-on, a guest of that organization never holds the academy's owner or admin role, a
 * custom role ranking at admin, or one holding permission-, role- or settings-management
 * permissions (iam org-guest-grant-rule.ts decides which). Refused at grant time by iam, and found
 * at sign-in here: the hook passes those grants as `academyRoles`, and such a guest is refused
 * every way in (single sign-on included) like an organization owner or admin.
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
  /** The Better Auth endpoint making it (`ctx.path`, a route template), or none outside an endpoint. */
  path: string | null | undefined;
  /** The endpoint's route parameters (`ctx.params`: an OAuth callback's provider id). */
  params?: unknown;
  /** The endpoint's body (`ctx.body`: `/sign-in/social`'s provider and ID token). */
  body?: unknown;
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
  const method = signInMethodFor({ path: create.path, params: create.params, body: create.body });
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
  /** The person's address is on none of the organization's verified domains (absent: on one). */
  guest?: boolean;
}

/**
 * An academy-level grant a guest may not hold (ruling c): in an academy of this organization, the
 * role word as iam names it (`owner`, `admin`, `custom:…`, `permission:…`).
 */
export interface OrgSsoAcademyRole {
  /** acc_…: the organization the academy belongs to. */
  accountId: string;
  name: string;
  /** ten_… */
  tenantId: string;
  role: string;
  /** The organization requires single sign-on. */
  ssoRequired: boolean;
  /** The person's address is on none of the organization's verified domains. */
  guest: boolean;
}

export type OrgSsoVerdict =
  | { kind: "allow" }
  /** An owner's passkey while single sign-on is required: allowed, audited, admins alerted. */
  | { kind: "break_glass"; accountIds: string[] }
  /** Refused: the organization whose single sign-on is the only way in. */
  | { kind: "refuse"; accountId: string; name: string }
  /**
   * Refused: a guest holds an owner or admin role in this organization (the grant is flagged), or
   * a forbidden academy-level role in one of its academies (`tenantId` set; ruling c).
   */
  | {
      kind: "refuse_guest_role";
      accountId: string;
      name: string;
      role: string;
      tenantId?: string;
    };

/** Whether a member may use this way in to this organization (pure; single sign-on aside). */
function wayInAllowed(
  m: OrgSsoMembership,
  attempt: Extract<OrgSsoAttempt, { kind: "sign_in" }>,
): boolean {
  if (m.guest)
    return attempt.method !== "other" && ORG_GUEST_SIGN_IN_METHODS.includes(attempt.method);
  return attempt.method === "passkey" && m.role === "owner";
}

/**
 * The verdict on a session create by someone with these memberships (and these academy-level
 * grants in organizations' academies, ruling c).
 */
export function orgSsoVerdict(
  attempt: OrgSsoAttempt,
  memberships: readonly OrgSsoMembership[],
  academyRoles: readonly OrgSsoAcademyRole[] = [],
): OrgSsoVerdict {
  const strict = memberships
    .filter((m) => m.ssoRequired)
    .sort((a, b) => a.accountId.localeCompare(b.accountId));
  // A guest never holds an owner or admin role there: no way in at all while they do, single
  // sign-on included (another realm's connection can't launder the role, auth realm r2).
  const privileged = strict.find((m) => m.guest && !guestMayHoldRole(m.role));
  if (privileged)
    return {
      kind: "refuse_guest_role",
      accountId: privileged.accountId,
      name: privileged.name,
      role: privileged.role,
    };
  const academy = [...academyRoles]
    .filter((r) => r.ssoRequired && r.guest)
    .sort(
      (a, b) => a.accountId.localeCompare(b.accountId) || a.tenantId.localeCompare(b.tenantId),
    )[0];
  if (academy)
    return {
      kind: "refuse_guest_role",
      accountId: academy.accountId,
      name: academy.name,
      role: academy.role,
      tenantId: academy.tenantId,
    };
  if (attempt.kind === "sso") return { kind: "allow" };
  const first = strict[0];
  if (!first) return { kind: "allow" };
  if (attempt.kind === "derived")
    return attempt.priorSession
      ? { kind: "allow" }
      : { kind: "refuse", accountId: first.accountId, name: first.name };
  const blocker = strict.find((m) => !wayInAllowed(m, attempt));
  if (blocker) return { kind: "refuse", accountId: blocker.accountId, name: blocker.name };
  // Every strict organization allowed it: an owner's passkey on its domain is a break-glass one.
  const glass = strict.filter((m) => !m.guest).map((m) => m.accountId);
  return glass.length ? { kind: "break_glass", accountIds: glass } : { kind: "allow" };
}
