import { toPublicId } from "@academorix/db";
import { dataRegion } from "@academorix/domain";
import { ai, assistant, config, tenancy } from "~encore/clients";

import type { AuditInput } from "../../../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { currentRegion } from "../../../../../../../platform/service-kit/env-config";
import { systemAuditMessage } from "../../../../../../../platform/service-kit/system-audit";
import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import { authDataFor } from "../../services/auth.service";
import { recordAudit } from "../../functions/audit-publish.function";
import { db } from "../../../../database/database";
import { realmUseRefusal, type OAuthRealm } from "./realm-rules";
import { emailOf, governingRealms } from "./realms";
import { grantRefusal, regionProblem, type GrantRefusal, type StoredGrant } from "./rules";
import type { GrantRecord } from "./store";

/*
 * Whether a grant may be used right now, asked on every use: the consent's own decision, each
 * code exchange, each refresh and each introspection (ACA-2714). Never cached, so a switch turned
 * off, a member removed or a grant revoked stops every token at once:
 *
 *   consent_missing  no grant
 *   grant_revoked    the person (or the system) revoked it
 *   grant_expired    90 days passed
 *   not_member       the person is no longer an active member of the grant's academy (or must
 *                    enrol a second factor first, or the academy is suspended)
 *   wrong_academy    the member's AuthData resolved to another academy than the grant's
 *   switch_off       `ai.oauth` is off for that academy, or the academy's AI switch is
 *   region_unknown   the academy's data region is not one this cell serves
 *   scope_missing    the use needs a scope the grant doesn't hold
 *
 * and the academy's (and its organization's) sign-in policy on the grant (ACA-2715,
 * realm-rules.ts), read fresh each time so a stricter policy stops grants already given:
 *
 *   session_ended       the policy's session lifetime, counted from the consent, has passed
 *   session_idle        the app made no call for longer than the policy's idle timeout
 *   sign_in_method      the consent was not made through single sign-on where the person must use
 *                       it, or with a way of signing in the policy no longer takes
 *   factor_required     the policy requires a second factor and the consent proved none
 *   policy_unavailable  the policy could not be read (never open)
 *
 * A member whose last role in the academy is taken away has every grant revoked at once
 * (lifecycle.ts), so the first check above answers `grant_revoked`.
 *
 * The member's AuthData is built the way the auth handler builds it (`authDataFor`) for the
 * grant's academy, never for one a client names: AGENTS.md rule 10.
 */

/** The flag every use checks, per academy (off in production; staging: the demo academy only). */
export const OAUTH_FLAG = "ai.oauth";

/** What other services answer, behind one object so tests can stand in for one of them. */
export const oauthDeps = {
  /** `ai.oauth` for the member's academy, read from the flag store. */
  flagOn: async (a: AuthData): Promise<boolean> =>
    (await config.capabilityFlag({ key: OAUTH_FLAG }, { authData: a })).on,
  /** The academy's own AI switch (DPIA C11: an outside assistant is Academorix AI). */
  aiOn: async (a: AuthData): Promise<boolean> => (await ai.availability({ authData: a })).on,
  /**
   * The area scopes the assistant offers this member for this client now: the overlap of the
   * academy's ceiling, their role and grants and their AI permissions (ACA-2716; the assistant
   * decides who may connect what: personas, minors, the staff switch). Throws when it is closed.
   */
  offeredScopes: async (
    a: AuthData,
    client: { key: string; name: string },
  ): Promise<readonly string[]> =>
    (
      await assistant.connectorConsent(
        { client: client.key, name: client.name, catalogue: "area" },
        { authData: a },
      )
    ).scopes,
  /**
   * The area scopes in force for this member now (layers 1 to 3 of ACA-2716), asked on every
   * introspection so a grant's scopes narrow at once when the academy, the role or the person's AI
   * permissions change. Unreadable = none.
   */
  scopesInEffect: async (a: AuthData): Promise<readonly string[]> =>
    (await assistant.connectorScopesNow({ authData: a })).scopes,
  /**
   * ACA-2895: whether the operator's block list holds this registered client or one of its origins
   * (the assistant owns the list). The assistant records a refused reconnect in the member's
   * academy. Throws when the list can't be read; the caller counts that as blocked.
   */
  clientBlocked: async (
    a: AuthData,
    client: { clientId: string; origins: readonly string[] },
  ): Promise<boolean> =>
    (
      await assistant.aiClientBlockCheck(
        { clientId: client.clientId, origins: [...client.origins], surface: "consent" },
        { authData: a },
      )
    ).blocked,
  /** The academy's data region, from tenancy. */
  tenantRegion: async (tenantId: string): Promise<string | null> =>
    (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0]?.dataRegion ?? null,
  /** The academy's display name, from tenancy. */
  tenantName: async (tenantId: string): Promise<string | null> =>
    (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0]?.name ?? null,
};

/** The region check against this cell (ADR 0046). */
export async function academyRegionProblem(tenantId: string) {
  const region = await oauthDeps.tenantRegion(tenantId).catch(() => null);
  return regionProblem(region, currentRegion(), dataRegion);
}

/**
 * The member's AuthData for one academy, built like the auth handler's: null when they are not
 * an active member, must enrol a second factor first, the academy is suspended or the account is
 * being deleted. No session, no second factor, never an operator or a support session.
 */
export async function memberAuthFor(userUuid: string, tenantId: string): Promise<AuthData | null> {
  const user = await db.queryRow<{
    name: string;
    personId: string | null;
    deletion_requested_at: Date | null;
  }>`SELECT name, "personId", "deletion_requested_at" FROM "user" WHERE id = ${userUuid}`;
  if (!user || user.deletion_requested_at) return null;
  let a: AuthData;
  try {
    a = await authDataFor(
      {
        method: "bearer",
        userUuid,
        name: user.name,
        personID: user.personId ?? null,
        sessionID: null,
        activeTenantId: tenantId,
        impersonationId: null,
        secondFactor: null,
        secondFactorAt: null,
      },
      null,
    );
  } catch {
    return null;
  }
  if (a.tenantID !== tenantId || a.factorEnrolmentDue || a.tenantStatus === "suspended")
    return null;
  return { ...a, operator: false, actingFor: null, sessionRef: null };
}

export type Standing =
  | { ok: true; a: AuthData; realms: OAuthRealm[] }
  | { ok: false; refusal: GrantRefusal; a: AuthData | null };

/** Every live check for one use of a grant (see the file comment). */
export async function grantStanding(
  grant: GrantRecord | null,
  now: Date,
  needsScope?: string,
): Promise<Standing> {
  const early = grant
    ? grantRefusal(grant, {
        now,
        memberTenant: grant.tenantId,
        flagOn: true,
        regionProblem: null,
      })
    : "consent_missing";
  if (!grant || early !== null) return { ok: false, refusal: early ?? "consent_missing", a: null };
  const a = await memberAuthFor(grant.userId, grant.tenantId);
  const flagOn = a
    ? (await oauthDeps.flagOn(a).catch(() => false)) && (await oauthDeps.aiOn(a).catch(() => false))
    : false;
  const refusal = grantRefusal(grant, {
    now,
    memberTenant: a?.tenantID ?? null,
    flagOn,
    regionProblem: await academyRegionProblem(grant.tenantId),
    ...(needsScope !== undefined ? { needsScope } : {}),
  });
  if (refusal !== null || !a) return { ok: false, refusal: refusal ?? "not_member", a };
  let realms: OAuthRealm[];
  let email: string | null;
  try {
    email = await emailOf(grant.userId);
    realms = await governingRealms(
      { uuid: grant.userId, publicId: publicUserId(grant.userId), email },
      grant.tenantId,
    );
  } catch {
    return { ok: false, refusal: "policy_unavailable", a };
  }
  const byRealm = realmUseRefusal(realms, grant, email, now.getTime());
  if (byRealm !== null) return { ok: false, refusal: byRealm, a };
  return { ok: true, a, realms };
}

/** The audit action names this server records (ids only: grant, client, family, token ids, scopes). */
export type OAuthAuditAction =
  | "oauth.grant_issued"
  | "oauth.token_issued"
  | "oauth.token_refreshed"
  | "oauth.token_revoked"
  | "oauth.grant_revoked"
  | "oauth.replay_refused";

/**
 * One audit line in the grant's academy: as the person when their AuthData is known, else as the
 * system ("Academorix OAuth"). Never a code, a token, a secret or a redirect address.
 */
export async function auditGrant(
  a: AuthData | null,
  grant: Pick<StoredGrant, "id" | "tenantId" | "clientId">,
  action: OAuthAuditAction,
  changes: NonNullable<AuditInput["changes"]> = [],
): Promise<void> {
  const input: AuditInput = {
    action,
    scopePath: a?.grantedPaths[0]?.split(".")[0] ?? "academy",
    target: { type: "oauth_grant", id: grant.id, label: grant.clientId.slice(0, 120) },
    changes: [
      { field: "clientId", after: grant.clientId.slice(0, 200), class: "internal" },
      ...changes,
    ],
  };
  if (a) await recordAudit(a, grant.tenantId, input);
  else await auditRecorded.publish(systemAuditMessage(grant.tenantId, "Academorix OAuth", input));
}

/** The person's public id from a stored user id. */
export const publicUserId = (userUuid: string): string => toPublicId("user", userUuid);
