import { AsyncLocalStorage } from "node:async_hooks";

import { toPublicId } from "@academorix/db";
import { APIError as AuthAPIError } from "better-auth/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { db } from "../../../infra/database";
import {
  orgSsoAttemptLabel,
  orgSsoAttemptOf,
  orgSsoVerdict,
  isReissuePath,
  type OrgSsoAttempt,
  type OrgSsoDerivedVia,
  type OrgSsoVerdict,
} from "../functions/org-sso-rule.function";
import { realmPolicyOf } from "../../identity/services/realm-policy.service";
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

export interface OrgSsoDeps {
  /** The person's organization memberships (`usr_…`). */
  memberships(userId: string): Promise<OrgSsoMembershipRow[]>;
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

export const liveOrgSsoDeps: OrgSsoDeps = {
  memberships: async (userId) => (await tenancy.organizationSsoMemberships({ userId })).memberships,
  ssoRequired: async (accountId) => {
    const policy = await realmPolicyOf("organization", accountId);
    return policy.sso.required || !!policy.methods.required?.includes("sso");
  },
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
  context?: { session?: { session: { id: string; userId: string } } | null };
}

/** The attempt and the verdict for a session create for the Better Auth user `userUuid`. */
async function judge(
  userUuid: string,
  call: OrgSsoCall | null | undefined,
  d: OrgSsoDeps,
): Promise<{ attempt: OrgSsoAttempt; verdict: OrgSsoVerdict }> {
  const path = call?.path ?? null;
  const mark = derivedCreates.getStore() ?? null;
  const first = orgSsoAttemptOf({ path, derived: mark?.via ?? null, priorSession: false });
  if (first.kind === "sso") return { attempt: first, verdict: { kind: "allow" } };
  const rows = await d.memberships(toPublicId("user", userUuid));
  const memberships = await Promise.all(
    rows.map(async (r) => ({ ...r, ssoRequired: await d.ssoRequired(r.accountId) })),
  );
  if (!memberships.some((m) => m.ssoRequired))
    return { attempt: first, verdict: { kind: "allow" } };
  // A strict member: a derived create needs its prior session, found live here.
  const current = call?.context?.session?.session ?? null;
  const priorId = mark
    ? mark.priorSessionId
    : isReissuePath(path) && current?.userId === userUuid
      ? current.id
      : null;
  const priorSession = priorId !== null && (await d.priorSessionLive(priorId, userUuid));
  const attempt = orgSsoAttemptOf({ path, derived: mark?.via ?? null, priorSession });
  return { attempt, verdict: orgSsoVerdict(attempt, memberships) };
}

/** The verdict for a session create (tests; the hook calls `enforceOrganizationSso`). */
export async function organizationSsoVerdict(
  userUuid: string,
  call: OrgSsoCall | null | undefined,
  d: OrgSsoDeps = deps,
): Promise<OrgSsoVerdict> {
  return (await judge(userUuid, call, d)).verdict;
}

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
