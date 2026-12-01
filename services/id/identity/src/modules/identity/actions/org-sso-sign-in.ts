import { AsyncLocalStorage } from "node:async_hooks";

import { toPublicId } from "@academorix/db";
import { isOrganizationGuest } from "@academorix/domain";
import { APIError as AuthAPIError } from "better-auth/api";
import { warn } from "encore.dev/log";
import { iam, tenancy } from "~encore/clients";

import {
  ACADEMY_ORGANIZATIONS_MAX,
  SIGN_IN_ACADEMIES_MAX,
  inChunks,
} from "../../../../../../platform/service-kit/id-batches";
import { db } from "../../../database/database";
import { activeMembershipsOf } from "../services/membership-store.service";
import {
  orgSsoAttemptLabel,
  orgSsoAttemptOf,
  orgSsoVerdict,
  isReissuePath,
  type OrgSsoAcademyRole,
  type OrgSsoAttempt,
  type OrgSsoDerivedVia,
  type OrgSsoMembership,
  type OrgSsoVerdict,
} from "./org-sso-rule";
import { realmPolicyOf } from "../services/realm-policy.service";
import {
  recordSecurityEventOrThrow,
  type SecurityEventInput,
} from "../../security/services/security-events-store.service";

/*
 * Where an organization's "single sign-on only" is enforced (CTO ruling, 28 Nov 2026): Better
 * Auth's `databaseHooks.session.create.before` (better-auth.ts) calls `enforceOrganizationSso`
 * for every session it is about to make, so no way in gets a session past it; hiding a button on
 * the sign-in page is presentation only. The rule itself, and its allow-list, is org-sso-rule.ts:
 * for a member of such an organization every create is refused unless it is single sign-on, the
 * owner's break-glass passkey, or a derived create whose prior session the hook finds live here.
 *
 *   refused       Better Auth answers 403 `ORGANIZATION_SSO_REQUIRED` with the organization's name
 *                 and its connection's label ("Microsoft Entra ID"), so the page can say, in the
 *                 person's language, which sign-in to use. The answer only reaches someone who
 *                 just proved the account (it never says whether an account exists). Recorded as
 *                 `sign_in.refused` (ids, the way and the route only).
 *   break-glass   an owner's passkey. Its record is the condition of the session (security review
 *                 r5): per organization `sign_in.break_glass` is written to security_events and an
 *                 `organization.break_glass_sign_in` audit line goes to each of its academies'
 *                 audit logs (tenancy `recordOrganizationBreakGlass`; actor id, organization id,
 *                 time, ids only). If either can't be written the sign-in is refused (503
 *                 `ORGANIZATION_BREAK_GLASS_UNRECORDED`). Then its other owners and admins are told
 *                 (tenancy `alertOrganizationBreakGlass`); a failed alert never fails the sign-in,
 *                 and is itself recorded (`sign_in.break_glass_alert_failed`).
 *
 *   guest role    a guest (an address on none of the organization's verified single sign-on
 *                 domains, option A, FIG-88) holding an owner or admin role: refused every way in,
 *                 single sign-on included (403 `ORGANIZATION_GUEST_ROLE_REFUSED`), recorded as
 *                 `sign_in.refused`, and the grant is flagged in tenancy
 *                 (`flagOrganizationGuestRole`: the member row is marked and an audit line goes to
 *                 each academy, ids only). The flag is best effort; the refusal is not. The same
 *                 refusal for a guest holding a forbidden academy-level role in one of a strict
 *                 organization's academies (CTO ruling c; iam `guestForbiddenAcademyGrants`),
 *                 recorded with the academy id; that grant is iam's, so nothing is flagged in
 *                 tenancy. The refusal points Academorix staff to their operator identity
 *                 (apps/academorix/docs/src/internal/runbooks/ops-access.md, step 6.5): support never uses an academy guest
 *                 account.
 *
 * Who is a member and with which role is tenancy's (`organizationSsoMemberships`); whether an
 * organization requires single sign-on is its realm policy held to the platform floor
 * (`realmPolicyOf`, cached 30 s). When either can't be read the sign-in is refused ("try again"):
 * never open, so an outage can't become a way around the rule.
 */

export interface OrgSsoMembershipRow {
  accountId: string;
  name: string;
  role: string;
}

/** A break-glass sign-in to one organization: who, which organization, when (ids only). */
export interface BreakGlassFact {
  /** acc_… */
  accountId: string;
  /** usr_… */
  userId: string;
  /** ISO time. */
  at: string;
}

/** A guest found holding an owner or admin role at sign-in (ids and the role word only). */
export interface GuestRoleFact {
  /** acc_… */
  accountId: string;
  /** usr_… */
  userId: string;
  role: string;
  /** ISO time. */
  at: string;
}

/** An academy-level grant iam says a guest may not hold, in an academy of an organization. */
export interface OrgSsoAcademyRoleRow {
  /** acc_… */
  accountId: string;
  name: string;
  /** ten_… */
  tenantId: string;
  role: string;
}

export interface OrgSsoDeps {
  /** The person's organization memberships (`usr_…`). */
  memberships(userId: string): Promise<OrgSsoMembershipRow[]>;
  /**
   * The person's forbidden-for-guests academy-level grants (`usr_…`) in academies of organizations
   * that require single sign-on (ruling c); none elsewhere.
   */
  academyRoles(userId: string): Promise<OrgSsoAcademyRoleRow[]>;
  /** The organization's verified single sign-on domains (lower case). */
  verifiedDomains(accountId: string): Promise<string[]>;
  /** The Better Auth user's address, or null. */
  emailOf(userUuid: string): Promise<string | null>;
  /** Flag a guest's owner or admin grant in tenancy (marks the member row, audits per academy). */
  flagGuestRole(fact: GuestRoleFact): Promise<void>;
  /** Whether the organization requires single sign-on. */
  ssoRequired(accountId: string): Promise<boolean>;
  /** The label of the organization's configured connection, or null. */
  ssoLabel(accountId: string): Promise<string | null>;
  /** The session is live, the Better Auth user's own and not an impersonation. */
  priorSessionLive(sessionId: string, userUuid: string): Promise<boolean>;
  /** Write a security event or throw. */
  record(e: SecurityEventInput): Promise<void>;
  /** Write the break-glass line to the organization's audit logs, or throw. */
  auditLine(fact: BreakGlassFact): Promise<void>;
  /** Tell the organization's other owners and admins about a break-glass sign-in. */
  alert(fact: BreakGlassFact): Promise<void>;
}

/** Whether an organization's realm policy requires single sign-on (cached 30 s by realmPolicyOf). */
async function liveSsoRequired(accountId: string): Promise<boolean> {
  const policy = await realmPolicyOf("organization", accountId);
  return policy.sso.required || !!policy.methods.required?.includes("sso");
}

/**
 * The person's academies (identity's own memberships), the organizations they belong to
 * (tenancy), and only for organizations that require single sign-on, the grants iam says a guest
 * may not hold there. No call to iam when none of their academies is in such an organization.
 * Both reads go in chunks (auth realm r4): tenancy and iam refuse a longer list, and every academy
 * the person belongs to is checked, however many.
 */
async function liveAcademyRoles(userId: string): Promise<OrgSsoAcademyRoleRow[]> {
  const tenantIds = [...new Set((await activeMembershipsOf(userId)).map((m) => m.tenantId))];
  if (tenantIds.length === 0) return [];
  const academies = await inChunks(
    tenantIds,
    ACADEMY_ORGANIZATIONS_MAX,
    async (chunk) => (await tenancy.academyOrganizations({ tenantIds: chunk })).academies,
  );
  const strict = new Map<string, boolean>();
  for (const accountId of new Set(academies.map((a) => a.accountId)))
    strict.set(accountId, await liveSsoRequired(accountId));
  const inStrict = academies.filter((a) => strict.get(a.accountId) === true);
  if (inStrict.length === 0) return [];
  const grants = await inChunks(
    inStrict.map((a) => a.tenantId),
    SIGN_IN_ACADEMIES_MAX,
    async (chunk) => (await iam.guestForbiddenAcademyGrants({ userId, tenantIds: chunk })).grants,
  );
  const academyOf = new Map(inStrict.map((a) => [a.tenantId, a]));
  return grants.flatMap((g) => {
    const a = academyOf.get(g.tenantId);
    return a ? [{ accountId: a.accountId, name: a.name, tenantId: g.tenantId, role: g.role }] : [];
  });
}

export const liveOrgSsoDeps: OrgSsoDeps = {
  memberships: async (userId) => (await tenancy.organizationSsoMemberships({ userId })).memberships,
  academyRoles: liveAcademyRoles,
  verifiedDomains: async (accountId) =>
    (
      await db.queryAll<{ domain: string }>`
        SELECT d.domain FROM sso_domains d JOIN sso_connections c ON c.id = d.connection_id
        WHERE c.realm_kind = 'organization' AND c.realm_id = ${accountId} AND d.status = 'verified'
        ORDER BY d.domain`
    ).map((r) => r.domain),
  emailOf: async (userUuid) =>
    (await db.queryRow<{ email: string }>`SELECT email FROM "user" WHERE id = ${userUuid}`)
      ?.email ?? null,
  flagGuestRole: async (fact) => {
    await tenancy.flagOrganizationGuestRole(fact);
  },
  ssoRequired: liveSsoRequired,
  ssoLabel: async (accountId) =>
    (
      await db.queryRow<{ label: string }>`
        SELECT label FROM sso_connections
        WHERE realm_kind = 'organization' AND realm_id = ${accountId} AND status = 'configured'
        ORDER BY created_at LIMIT 1`
    )?.label ?? null,
  priorSessionLive: async (sessionId, userUuid) =>
    !!(await db.queryRow<{ id: string }>`
      SELECT id FROM "session"
      WHERE id = ${sessionId} AND "userId" = ${userUuid} AND "expiresAt" > now()
        AND "impersonationId" IS NULL`),
  record: recordSecurityEventOrThrow,
  auditLine: async (fact) => {
    await tenancy.recordOrganizationBreakGlass(fact);
  },
  alert: async (fact) => {
    await tenancy.alertOrganizationBreakGlass(fact);
  },
};

let deps: OrgSsoDeps = liveOrgSsoDeps;

/** Tests pin what tenancy answers (null puts the live reads back). */
export const setOrgSsoDepsForTests = (d: OrgSsoDeps | null) => {
  deps = d ?? liveOrgSsoDeps;
};

/** The refusal Better Auth answers with: a stable code, the organization and its sign-in. */
export const ORGANIZATION_SSO_REQUIRED = "ORGANIZATION_SSO_REQUIRED";
/** A guest holding an owner or admin role in an organization that requires single sign-on. */
export const ORGANIZATION_GUEST_ROLE_REFUSED = "ORGANIZATION_GUEST_ROLE_REFUSED";
/** A break-glass sign-in whose record couldn't be written: refused, try again. */
export const ORGANIZATION_BREAK_GLASS_UNRECORDED = "ORGANIZATION_BREAK_GLASS_UNRECORDED";

/** Identity's own mark on a derived session create: the way and the session it extends. */
interface DerivedMark {
  via: OrgSsoDerivedVia;
  priorSessionId: string;
}

const derivedCreates = new AsyncLocalStorage<DerivedMark>();

/**
 * Run a session create that only extends `priorSessionId` (desktop-sign-in.ts). The mark lives in
 * this process's async context, so nothing a request sends can set it; the hook still checks that
 * the prior session is live and the same person's before it lets a strict member through.
 */
export function runDerivedSessionCreate<T>(
  mark: DerivedMark,
  create: () => Promise<T>,
): Promise<T> {
  return derivedCreates.run(mark, create);
}

/**
 * What the session create hook passes: Better Auth's endpoint context (its path, and the session
 * the request is signed in with, when it has one), or nothing outside an endpoint.
 */
export interface OrgSsoCall {
  path?: string | null;
  /** The endpoint's route parameters (an OAuth callback's provider id, sign-in-method.ts). */
  params?: unknown;
  /** The endpoint's body (an ID-token sign-in's provider at `/sign-in/social`, sign-in-method.ts). */
  body?: unknown;
  context?: { session?: { session: { id: string; userId: string } } | null };
}

/**
 * The person's organization memberships and forbidden academy-level roles, judged against each
 * strict organization's verified domains read now, or null when none of them requires single
 * sign-on.
 */
export async function strictRolesOf(
  userUuid: string,
  d: OrgSsoDeps,
): Promise<{ memberships: OrgSsoMembership[]; academyRoles: OrgSsoAcademyRole[] } | null> {
  const userId = toPublicId("user", userUuid);
  const [rows, academyRows] = await Promise.all([d.memberships(userId), d.academyRoles(userId)]);
  const [judged, academyJudged] = await Promise.all([
    Promise.all(rows.map(async (r) => ({ ...r, ssoRequired: await d.ssoRequired(r.accountId) }))),
    Promise.all(
      academyRows.map(async (r) => ({ ...r, ssoRequired: await d.ssoRequired(r.accountId) })),
    ),
  ]);
  if (!judged.some((m) => m.ssoRequired) && !academyJudged.some((r) => r.ssoRequired)) return null;
  // Option A: the rule binds the addresses on each strict organization's verified domains, read
  // now (a domain verified or removed re-classifies this very sign-in).
  const email = await d.emailOf(userUuid);
  const domains = new Map<string, Promise<string[]>>();
  const domainsOf = (accountId: string): Promise<string[]> => {
    const known = domains.get(accountId);
    if (known) return known;
    const read = d.verifiedDomains(accountId);
    domains.set(accountId, read);
    return read;
  };
  const memberships = await Promise.all(
    judged.map(async (m) =>
      m.ssoRequired ? { ...m, guest: isOrganizationGuest(email, await domainsOf(m.accountId)) } : m,
    ),
  );
  const academyRoles: OrgSsoAcademyRole[] = await Promise.all(
    academyJudged
      .filter((r) => r.ssoRequired)
      .map(async (r) => ({
        ...r,
        guest: isOrganizationGuest(email, await domainsOf(r.accountId)),
      })),
  );
  return { memberships, academyRoles };
}

/** The attempt and the verdict for a session create for the Better Auth user `userUuid`. */
async function judge(
  userUuid: string,
  call: OrgSsoCall | null | undefined,
  d: OrgSsoDeps,
): Promise<{ attempt: OrgSsoAttempt; verdict: OrgSsoVerdict }> {
  const path = call?.path ?? null;
  const params = call?.params;
  const body = call?.body;
  const mark = derivedCreates.getStore() ?? null;
  const first = orgSsoAttemptOf({
    path,
    params,
    body,
    derived: mark?.via ?? null,
    priorSession: false,
  });
  // No early allow for single sign-on (auth realm r2): a guest's owner or admin role, or a
  // forbidden academy-level role, refuses it like every other way in.
  const roles = await strictRolesOf(userUuid, d);
  if (!roles) return { attempt: first, verdict: { kind: "allow" } };
  const { memberships, academyRoles } = roles;
  if (first.kind === "sso")
    return { attempt: first, verdict: orgSsoVerdict(first, memberships, academyRoles) };
  // A strict member: a derived create needs its prior session, found live here.
  const current = call?.context?.session?.session ?? null;
  const priorId = mark
    ? mark.priorSessionId
    : isReissuePath(path) && current?.userId === userUuid
      ? current.id
      : null;
  const priorSession = priorId !== null && (await d.priorSessionLive(priorId, userUuid));
  const attempt = orgSsoAttemptOf({ path, params, body, derived: mark?.via ?? null, priorSession });
  return { attempt, verdict: orgSsoVerdict(attempt, memberships, academyRoles) };
}

/**
 * The first organization (by id) the person belongs to that requires single sign-on, or null. The
 * password rule (password-policy.ts) refuses setting a password for such a member: it could never
 * sign them in ("Your organisation signs you in with SSO").
 */
export async function ssoRequiredOrganizationOf(
  userUuid: string,
  d: OrgSsoDeps = deps,
): Promise<{ accountId: string; name: string } | null> {
  const rows = await d.memberships(toPublicId("user", userUuid));
  for (const r of [...rows].sort((a, b) => a.accountId.localeCompare(b.accountId)))
    if (await d.ssoRequired(r.accountId)) return { accountId: r.accountId, name: r.name };
  return null;
}

/** The verdict for a session create (tests; the hook calls `enforceOrganizationSso`). */
export async function organizationSsoVerdict(
  userUuid: string,
  call: OrgSsoCall | null | undefined,
  d: OrgSsoDeps = deps,
): Promise<OrgSsoVerdict> {
  return (await judge(userUuid, call, d)).verdict;
}

/**
 * A guest's owner, admin or forbidden academy-level role in a strict organization, judged as at
 * sign-in, or null (auth realm r3). Sessions made from another one without Better Auth's create
 * hook (a realm host's child session, custom-host-sign-in.ts; the console hand-off,
 * console-handoff-redeem.ts) ask it, so a role that became forbidden since the parent's sign-in
 * isn't carried into a new session. Throws when it can't be read: the caller refuses.
 */
export async function heldGuestRole(
  userUuid: string,
  d: OrgSsoDeps = deps,
): Promise<{ accountId: string; name: string; role: string; tenantId: string | null } | null> {
  const roles = await strictRolesOf(userUuid, d);
  if (!roles) return null;
  const verdict = orgSsoVerdict({ kind: "sso" }, roles.memberships, roles.academyRoles);
  if (verdict.kind !== "refuse_guest_role") return null;
  return {
    accountId: verdict.accountId,
    name: verdict.name,
    role: verdict.role,
    tenantId: verdict.tenantId ?? null,
  };
}

/** Where Academorix staff read why they never use an academy guest account (Ops runbook). */
export const OPERATOR_IDENTITY_RUNBOOK =
  "apps/academorix/docs/src/internal/runbooks/ops-access.md, step 6.5";

/** The words of a guest-role refusal (sign-in, and a session made from another). */
export const guestRoleRefusalMessage = (organization: string) =>
  `${organization} doesn't let a guest hold an owner or admin role. Ask its owners to change your role. Academorix staff: use your operator identity, never an academy guest account (${OPERATOR_IDENTITY_RUNBOOK}).`;

/** The guest-role refusal: the organization, what to do, and the operator runbook for staff. */
export const guestRoleRefused = (organization: string) =>
  new AuthAPIError("FORBIDDEN", {
    code: ORGANIZATION_GUEST_ROLE_REFUSED,
    message: guestRoleRefusalMessage(organization),
    organization,
    runbook: OPERATOR_IDENTITY_RUNBOOK,
  });

const unavailable = () =>
  new AuthAPIError("SERVICE_UNAVAILABLE", {
    code: "ORGANIZATION_SSO_UNAVAILABLE",
    message: "We couldn't check how your organization signs in. Try again in a moment.",
  });

const unrecorded = () =>
  new AuthAPIError("SERVICE_UNAVAILABLE", {
    code: ORGANIZATION_BREAK_GLASS_UNRECORDED,
    message:
      "We couldn't record this break-glass sign-in, so it wasn't allowed. Try again in a moment.",
  });

/** The route a record keeps: the path's words, `/` read as `.` (`/verify-email` → `verify-email`). */
const routeOf = (path: string | null | undefined): string =>
  path
    ? path
        .replace(/^\/+/, "")
        .replace(/\//g, ".")
        .replace(/[^A-Za-z0-9_.:-]/g, "_")
    : "none";

const errorKind = (e: unknown) => (e instanceof Error ? e.name : "error");

/**
 * The session create hook's guard: throws the refusal, records and alerts a break-glass sign-in
 * (refusing it when its record can't be written), and lets everything else through untouched.
 */
export async function enforceOrganizationSso(
  userUuid: string,
  call: OrgSsoCall | null | undefined,
  d: OrgSsoDeps = deps,
): Promise<OrgSsoVerdict> {
  let judged: { attempt: OrgSsoAttempt; verdict: OrgSsoVerdict };
  try {
    judged = await judge(userUuid, call, d);
  } catch (e) {
    warn("organization single sign-on rule unavailable", { error: errorKind(e) });
    throw unavailable();
  }
  const { attempt, verdict } = judged;
  const actorId = toPublicId("user", userUuid);
  if (verdict.kind === "refuse_guest_role") {
    await d
      .record({
        action: "sign_in.refused",
        actorId,
        realm: { kind: "organization", id: verdict.accountId },
        details: {
          reason: verdict.tenantId ? "organization_guest_academy_role" : "organization_guest_role",
          method: orgSsoAttemptLabel(attempt),
          route: routeOf(call?.path),
          ...(verdict.tenantId ? { academy: verdict.tenantId } : {}),
        },
      })
      .catch((e: unknown) =>
        warn("security event not recorded", { action: "sign_in.refused", error: errorKind(e) }),
      );
    if (verdict.tenantId) throw guestRoleRefused(verdict.name);
    const fact = {
      accountId: verdict.accountId,
      userId: actorId,
      role: verdict.role,
      at: new Date().toISOString(),
    };
    await d.flagGuestRole(fact).catch(async (e: unknown) => {
      warn("guest role not flagged", { accountId: verdict.accountId, error: errorKind(e) });
      await d
        .record({
          action: "sign_in.guest_role_flag_failed",
          actorId,
          realm: { kind: "organization", id: verdict.accountId },
          details: { error: errorKind(e) },
        })
        .catch(() => undefined);
    });
    throw guestRoleRefused(verdict.name);
  }
  if (verdict.kind === "refuse") {
    const label = await d.ssoLabel(verdict.accountId).catch(() => null);
    await d
      .record({
        action: "sign_in.refused",
        actorId,
        realm: { kind: "organization", id: verdict.accountId },
        details: {
          reason: "organization_sso_required",
          method: orgSsoAttemptLabel(attempt),
          route: routeOf(call?.path),
        },
      })
      .catch((e: unknown) =>
        warn("security event not recorded", { action: "sign_in.refused", error: errorKind(e) }),
      );
    throw new AuthAPIError("FORBIDDEN", {
      code: ORGANIZATION_SSO_REQUIRED,
      message: label
        ? `${verdict.name} signs in with ${label} only. Use its single sign-on.`
        : `${verdict.name} signs in with its single sign-on only.`,
      organization: verdict.name,
      sso: label,
    });
  }
  if (verdict.kind === "break_glass") {
    const at = new Date().toISOString();
    // Every record first: no break-glass session exists without them.
    for (const accountId of verdict.accountIds) {
      try {
        await d.record({
          action: "sign_in.break_glass",
          actorId,
          realm: { kind: "organization", id: accountId },
          details: { method: "passkey" },
        });
        await d.auditLine({ accountId, userId: actorId, at });
      } catch (e) {
        warn("break-glass sign-in not recorded: refused", { accountId, error: errorKind(e) });
        throw unrecorded();
      }
    }
    for (const accountId of verdict.accountIds)
      await d.alert({ accountId, userId: actorId, at }).catch(async (e: unknown) => {
        warn("break-glass alert not sent", { accountId, error: errorKind(e) });
        await d
          .record({
            action: "sign_in.break_glass_alert_failed",
            actorId,
            realm: { kind: "organization", id: accountId },
            details: { error: errorKind(e) },
          })
          .catch((r: unknown) =>
            warn("security event not recorded", {
              action: "sign_in.break_glass_alert_failed",
              error: errorKind(r),
            }),
          );
      });
  }
  return verdict;
}
