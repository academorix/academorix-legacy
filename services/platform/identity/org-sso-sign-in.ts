import { toPublicId } from "@academorix/db";
import { APIError as AuthAPIError } from "better-auth/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { db } from "./db";
import { orgSsoMethodOf, orgSsoVerdict, type OrgSsoVerdict } from "./org-sso-rule";
import { realmPolicyOf } from "./realm-policy";
import { recordSecurityEvent } from "./security-events-store";

/*
 * Where an organization's "single sign-on only" is enforced (CTO ruling, 28 Nov 2026): Better
 * Auth's `databaseHooks.session.create.before` (better-auth.ts) calls `enforceOrganizationSso`
 * for every session it is about to make, so no way in (the browser's passkey, the apps' native
 * passkey, a password, an email link or code, a social or phone sign-in) gets a session past it;
 * hiding a button on the sign-in page is presentation only. The rule itself is org-sso-rule.ts.
 *
 *   refused       Better Auth answers 403 `ORGANIZATION_SSO_REQUIRED` with the organization's name
 *                 and its connection's label ("Microsoft Entra ID"), so the page can say, in the
 *                 person's language, which sign-in to use. The answer only reaches someone who
 *                 just proved the account (it never says whether an account exists). Recorded as
 *                 `sign_in.refused` (ids and the method only).
 *   break-glass   an owner's passkey: the session is made, `sign_in.break_glass` is recorded per
 *                 organization (actor id, organization id, time; no other personal data), and its
 *                 other owners and admins are told through notifications (tenancy
 *                 `alertOrganizationBreakGlass`). Best effort after the decision: a failed alert
 *                 never fails the sign-in.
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

export interface OrgSsoDeps {
  /** The person's organization memberships (`usr_…`). */
  memberships(userId: string): Promise<OrgSsoMembershipRow[]>;
  /** Whether the organization requires single sign-on. */
  ssoRequired(accountId: string): Promise<boolean>;
  /** The label of the organization's configured connection, or null. */
  ssoLabel(accountId: string): Promise<string | null>;
  /** Tell the organization's other owners and admins about a break-glass sign-in. */
  alert(input: { accountId: string; userId: string; at: string }): Promise<void>;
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
  alert: async (input) => {
    await tenancy.alertOrganizationBreakGlass(input);
  },
};

let deps: OrgSsoDeps = liveOrgSsoDeps;

/** Tests pin what tenancy answers (null puts the live reads back). */
export const setOrgSsoDepsForTests = (d: OrgSsoDeps | null) => {
  deps = d ?? liveOrgSsoDeps;
};

/** The refusal Better Auth answers with: a stable code, the organization and its sign-in. */
export const ORGANIZATION_SSO_REQUIRED = "ORGANIZATION_SSO_REQUIRED";

/** The verdict for a session create on `path` for the Better Auth user `userUuid`. */
export async function organizationSsoVerdict(
  userUuid: string,
  path: string | null | undefined,
  d: OrgSsoDeps = deps,
): Promise<OrgSsoVerdict> {
  const method = orgSsoMethodOf(path);
  if (method === null || method === "sso") return { kind: "allow" };
  const userId = toPublicId("user", userUuid);
  const rows = await d.memberships(userId);
  const memberships = await Promise.all(
    rows.map(async (r) => ({ ...r, ssoRequired: await d.ssoRequired(r.accountId) })),
  );
  return orgSsoVerdict(method, memberships);
}

const unavailable = () =>
  new AuthAPIError("SERVICE_UNAVAILABLE", {
    code: "ORGANIZATION_SSO_UNAVAILABLE",
    message: "We couldn't check how your organization signs in. Try again in a moment.",
  });

/**
 * The session create hook's guard: throws the refusal, records and alerts a break-glass sign-in,
 * and lets everything else through untouched.
 */
export async function enforceOrganizationSso(
  userUuid: string,
  path: string | null | undefined,
  d: OrgSsoDeps = deps,
): Promise<OrgSsoVerdict> {
  let verdict: OrgSsoVerdict;
  try {
    verdict = await organizationSsoVerdict(userUuid, path, d);
  } catch (e) {
    warn("organization single sign-on rule unavailable", {
      error: e instanceof Error ? e.name : "error",
    });
    throw unavailable();
  }
  const actorId = toPublicId("user", userUuid);
  const method = orgSsoMethodOf(path) ?? "other";
  if (verdict.kind === "refuse") {
    const label = await d.ssoLabel(verdict.accountId).catch(() => null);
    await recordSecurityEvent({
      action: "sign_in.refused",
      actorId,
      realm: { kind: "organization", id: verdict.accountId },
      details: { reason: "organization_sso_required", method },
    });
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
    for (const accountId of verdict.accountIds) {
      await recordSecurityEvent({
        action: "sign_in.break_glass",
        actorId,
        realm: { kind: "organization", id: accountId },
        details: { method: "passkey" },
      });
      await d
        .alert({ accountId, userId: actorId, at })
        .catch((e: unknown) =>
          warn("break-glass alert not sent", { error: e instanceof Error ? e.name : "error" }),
        );
    }
  }
  return verdict;
}
