import { isWithin } from "@academorix/domain";
import { effectiveSessionMaxAgeHours } from "@academorix/identity";
import { resolvePermissions } from "@academorix/iam";
import { isLtreePath, toPublicId, tryFromPublicId } from "@academorix/db";
import { Gateway, type Header } from "encore.dev/api";
import { AUTH_HANDLER_KEYS, slimAuthData } from "@academorix/backend-kit/auth-data";
import { authHandler } from "encore.dev/auth";
import { warn } from "encore.dev/log";
import { iam, tenancy } from "~encore/clients";

import type {
  ActingFor,
  AuthData,
  AuthMethod,
  SecondFactor,
  SessionRealm,
} from "../../../../../../platform/service-kit/auth-data";
import { toIamGrants } from "../../../../../../platform/service-kit/grants";
import { holdsStaffRole } from "../../../../../../platform/service-kit/staff-role";
import { SESSION_ENDED } from "../../../../../../platform/service-kit/support-access";
import {
  API_KEY_PREFIX,
  grantsForKey,
  resolveApiKey,
  type ApiKeyAccess,
  type ResolvedApiKey,
} from "./api-key-lookup.service";
import { accountClosed } from "../actions/account-closed";
import { getAuth } from "./better-auth.service";
import { factorEnrolmentDue } from "./factor-enforcement.service";
import { consoleRoleOf } from "../../console/functions/console-role.function";
import { impersonationContextCached, isOperatorCached } from "../actions/impersonation.action";
import { verifyAccessJwt } from "./jwks.service";
import { membershipOf } from "./membership-store.service";
import {
  operatorEnrolmentOf,
  operatorSessionInfo,
} from "../../operator/services/operator-session.service";
import { memberSessionLocked } from "../../session_lock/services/session-lock.service";
import { sealSessionRef } from "../actions/session-ref";
import { opsAccessGranted } from "./ops-claim.service";
import { authorityPrincipalOf } from "./authority-principal-store.service";
import {
  academyRealmPolicy,
  judgeRealmSession,
  realmPolicyOf,
  touchRealmSession,
} from "./realm-policy.service";
import { familyLiveForSession } from "../actions/refresh-token-store";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { judgeSessionIdle } from "../actions/session-idle";
import { db } from "../../../database/database";
import {
  academyEntryFor,
  academyOrganizationOf,
  noteRealmSignInRequired,
  orgEntriesFor,
  recordBreakGlassEntry,
  sessionFactsOf,
  UNKNOWN_SESSION,
} from "../actions/realm-entry";
import { shorterStepUp, type EntryRefusal } from "../actions/realm-entry-rule";
import type { RealmSessionFacts } from "../actions/realm-session-rule";
import { asSecondFactor } from "../functions/second-factor.function";
import { apiOriginRule, SITE_ORIGIN_REFUSAL } from "../functions/site-origin-guard.function";
import { assertLiveInAcademy, checkCredentialLive } from "../actions/token-revocation";
import { issuedAtOf } from "../actions/token-revocation-rule";
import { coded } from "../../../../../../platform/service-kit/errors";

/*
 * The one authHandler. A session cookie, a bearer session token, a JWKS-verified JWT or an
 * academy API key (`Bearer amx_…`, identity/api-keys.ts) becomes AuthData. ACA-2783: a session whose
 * token was traded for a refresh family (refresh-tokens.ts) answers only to its access JWT, whose
 * family must still be live; a member's own session ends when idle (session-idle.ts). The tenant is the session's `activeTenantId` (or the JWT's claim) and is
 * re-checked against an active membership; grants come from iam (cached per user × tenant),
 * and whether the academy is read-only (trial ended, no plan) from tenancy.
 * The only client headers read besides credentials are X-Scope-Path, kept only inside a grant,
 * and X-Tenant-Hint (ADR 0014 §5: the console tab's academy, from its host), used only when the
 * caller holds an active membership there — otherwise the session default applies, so a foreign
 * tenant's rows answer not_found exactly as they would without the header.
 * Every credential is also checked against the member's revoked-before stamps and, for a JWT,
 * its session (token-revocation.ts, ACA-2919): an ended session is dead within 5 s, and the
 * check fails closed.
 */

export interface AuthParams {
  authorization?: Header<"Authorization">;
  cookie?: Header<"Cookie">;
  scopePath?: Header<"X-Scope-Path">;
  tenantHint?: Header<"X-Tenant-Hint">;
  /**
   * The Ops Worker's signed "this request passed Cloudflare Access" claim (identity/ops-claim.ts). Operator authority
   * needs a valid one for the session's own user; any other caller's value fails the signature.
   */
  opsClaim?: Header<"X-Academorix-Ops-Claim">;
  /** Read only to refuse an academy-website origin (ADR-0021 §4); never trusted for anything. */
  origin?: Header<"Origin">;
}

interface Identified {
  method: AuthMethod;
  userUuid: string;
  name: string;
  personID: string | null;
  sessionID: string | null;
  activeTenantId: string | null;
  /** The Support Service's session id when this is an Impersonation Session (spec 046). */
  impersonationId?: string | null;
  /** The second factor the session's sign-in completed (identity/second-factor.ts). */
  secondFactor?: SecondFactor | null;
  /** When the session last proved a second factor (lib/step-up.ts): the session row, or the JWT's claim. */
  secondFactorAt?: string | null;
  /** When the session last confirmed through its realm's single sign-on (sso-step-up.ts). */
  ssoStepUpAt?: string | null;
  /** When the session row was created (the operator session policy counts from it). */
  sessionCreatedAt?: string | null;
  /** An API key's access (read-only keys have every write refused). */
  apiKeyAccess?: ApiKeyAccess;
  /** The API key's public id (`apk_…`), for its request log (ACA-949). */
  apiKeyId?: string;
  /** A scoped key's scope and permission groups (row 20.30): its creator's grants are narrowed. */
  apiKeyScope?: Pick<ResolvedApiKey, "scopePath" | "permissions">;
  /** The realm a host-bound child session names (custom-host-sign-in.ts); session credentials only. */
  realmKind?: string | null;
  realmId?: string | null;
  lastActiveAt?: string | null;
  signInMethod?: string | null;
  providerMfa?: boolean;
  /** The session user's email (the Ops claim must name this person); session credentials only. */
  email?: string | null;
  /** ACA-2769: a role changed since the session's token was issued (session-rotation.ts). */
  rotationDue?: boolean;
  /**
   * When the credential was issued, epoch ms (a JWT's `iat`, the session row's or the API key's
   * creation): compared with the revoked-before stamps (token-revocation.ts). Null = unknown.
   */
  issuedAt?: number | null;
}

const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function identify(p: AuthParams): Promise<Identified | null> {
  const bearer = p.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (bearer?.startsWith(API_KEY_PREFIX)) {
    const k = await resolveApiKey(bearer);
    if (!k) return null;
    // The key acts as its creator, pinned to its academy; no session, never an operator.
    return {
      method: "api_key",
      userUuid: k.userUuid,
      name: k.userName,
      personID: null,
      sessionID: null,
      activeTenantId: toPublicId("tenant", k.tenantUuid),
      apiKeyAccess: k.access,
      apiKeyId: toPublicId("apiKey", k.keyUuid),
      apiKeyScope: { scopePath: k.scopePath, permissions: k.permissions },
      issuedAt: issuedAtOf({ createdAt: k.createdAt }),
    };
  }
  if (bearer && JWT.test(bearer)) {
    const claims = await verifyAccessJwt(bearer);
    if (!claims) return null;
    // Sign-in by realm: a session bound to a realm's host is never carried by a JWT (it would
    // drop the realm and its policy). One minted from such a session is refused.
    if (typeof claims.sid === "string" && (await isRealmSession(claims.sid))) return null;
    // ACA-2783: a rotated JWT dies with its family (a reuse, sign out, idle), within 30 seconds.
    if (
      claims.rot === true &&
      !(typeof claims.sid === "string" && (await familyLiveForSession(claims.sid)))
    )
      return null;
    return {
      method: "jwt",
      userUuid: claims.sub,
      name: claims.name ?? "",
      personID: claims.personId ?? null,
      // The session the JWT was minted from (claim `sid`). Only identity's switch-tenant writes
      // through it, and it re-checks that the session is still live first.
      sessionID: typeof claims.sid === "string" ? claims.sid : null,
      activeTenantId: claims.activeTenantId ?? null,
      impersonationId: claims.impersonationId ?? null,
      secondFactor: asSecondFactor(claims.secondFactor),
      // ACA-2769: the proof's time travels in the JWT minted from the session row, so the phone
      // app's requests are judged by lib/step-up.ts like a cookie's (it mints a new JWT after a
      // step-up). Only with its label: a time without a known factor proves nothing.
      secondFactorAt: asSecondFactor(claims.secondFactor) ? isoClaim(claims.secondFactorAt) : null,
      issuedAt: issuedAtOf({ iatSeconds: claims.iat }),
    };
  }
  const headers = new Headers();
  if (bearer) headers.set("authorization", `Bearer ${bearer}`);
  else if (p.cookie) headers.set("cookie", p.cookie);
  else return null;
  const s = await getAuth().api.getSession({ headers });
  if (!s) return null;
  const user = s.user as typeof s.user & { personId?: string | null };
  const session = s.session as typeof s.session & {
    activeTenantId?: string | null;
    impersonationId?: string | null;
    secondFactor?: string | null;
    secondFactorAt?: Date | string | null;
    ssoStepUpAt?: Date | string | null;
    realmKind?: string | null;
    realmId?: string | null;
    lastActiveAt?: Date | string | null;
    signInMethod?: string | null;
    providerMfa?: boolean | null;
    client?: string | null;
    refreshBound?: boolean | null;
    rotateDue?: boolean | null;
  };
  // The platform's session lifetime ends every session. An academy's shorter one (spec 044, 5.8)
  // applies only while that academy is the one in use (realm-entry-rule.ts, ACA-2778): it no longer
  // ends the session in the person's other academies.
  if (sessionTooOld(session.createdAt)) return null;
  // ACA-2783: the token of a refresh-bound session was traded for a family; only the family's
  // access JWT works now (as a bearer or as a cookie, the token itself is refused).
  if (session.refreshBound === true) return null;
  // ACA-2783: a member's own session ends after its idle window (session-idle.ts).
  const idle = await judgeSessionIdle({
    id: session.id,
    userId: user.id,
    client: session.client ?? null,
    lastActiveAt: session.lastActiveAt ?? null,
    realmKind: session.realmKind ?? null,
    impersonationId: session.impersonationId ?? null,
  });
  if (idle === "ended") return null;
  return {
    method: bearer ? "bearer" : "session_cookie",
    userUuid: user.id,
    name: user.name,
    email: user.email ?? null,
    personID: user.personId ?? null,
    sessionID: session.id,
    activeTenantId: session.activeTenantId ?? null,
    impersonationId: session.impersonationId ?? null,
    secondFactor: asSecondFactor(session.secondFactor),
    secondFactorAt: session.secondFactorAt ? new Date(session.secondFactorAt).toISOString() : null,
    ssoStepUpAt: session.ssoStepUpAt ? new Date(session.ssoStepUpAt).toISOString() : null,
    sessionCreatedAt: session.createdAt ? new Date(session.createdAt).toISOString() : null,
    issuedAt: issuedAtOf({ createdAt: session.createdAt ?? null }),
    realmKind: session.realmKind ?? null,
    realmId: session.realmId ?? null,
    lastActiveAt: session.lastActiveAt ? new Date(session.lastActiveAt).toISOString() : null,
    signInMethod: session.signInMethod ?? null,
    providerMfa: session.providerMfa === true,
    ...(session.rotateDue === true ? { rotationDue: true } : {}),
  };
}

/** A JWT's `secondFactorAt` claim as an ISO time, or null when absent or not a time. */
export function isoClaim(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 40) return null;
  const at = Date.parse(v);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** Whether a session is bound to a realm's host (custom-host-sign-in.ts). */
async function isRealmSession(sessionId: string): Promise<boolean> {
  const row = await db.queryRow<{ realm: string | null }>`
    SELECT "realmKind" AS realm FROM "session" WHERE id = ${sessionId}`;
  return !!row?.realm && row.realm !== "academy";
}

/** The bound realm's verdict on a host session, or null for any other session (refusal throws). */
async function realmVerdictOf(id: Identified) {
  if (!id.realmId) return null;
  // An academy's host follows its own sign-in policy once it opted in (ACA-1463).
  const policy =
    id.realmKind === "academy"
      ? await academyRealmPolicy(id.realmId)
      : id.realmKind === "organization" || id.realmKind === "authority"
        ? await realmPolicyOf(id.realmKind, id.realmId)
        : null;
  if (!policy) return null;
  const verdict = judgeRealmSession(policy, {
    createdAt: id.sessionCreatedAt ?? null,
    lastActiveAt: id.lastActiveAt ?? null,
    signInMethod: id.signInMethod ?? null,
    secondFactor: id.secondFactor ?? null,
    secondFactorAt: id.secondFactorAt ?? null,
    providerMfa: id.providerMfa === true,
  });
  if (!verdict.ok) {
    await recordSecurityEvent({
      action: "session.ended_by_policy",
      subjectId: toPublicId("user", id.userUuid),
      // A policy answered only for an academy, organization or authority session.
      realm: { kind: id.realmKind as string, id: id.realmId },
      details: { reason: verdict.reason },
    });
    // The session is over on this host: deleting it keeps the event from repeating.
    if (id.sessionID)
      await db.exec`DELETE FROM "session" WHERE id = ${id.sessionID}`.catch(() => undefined);
    throw coded.unauthenticated("identity_session_ended", "the session ended; sign in again");
  }
  if (id.sessionID) void touchRealmSession(id.sessionID, id.lastActiveAt ?? null);
  return verdict;
}

const realmExtras = (v: Awaited<ReturnType<typeof realmVerdictOf>>) =>
  v ? { stepUpMinutes: v.stepUpMinutes, ...(v.factorDue ? { realmFactorDue: true } : {}) } : {};

/**
 * Whether a session created at `createdAt` outlived the platform's session lifetime. An academy's
 * own shorter lifetime is judged while it is the academy in use (realm-entry-rule.ts, ACA-2778).
 */
export function sessionTooOld(createdAt: Date | string, now = Date.now()): boolean {
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return false;
  return now - created > effectiveSessionMaxAgeHours() * 3_600_000;
}

/**
 * The facts the realm entry rule judges a session by: identify()'s, or the session row's when the
 * caller didn't read them (a JWT's `sid`, switchTenant, the desktop exchange). An ended session, or
 * a JWT with no `sid`, has none: a realm that judges the way in sends it to sign in again.
 */
async function entryFactsOf(id: Identified): Promise<RealmSessionFacts> {
  if (id.signInMethod !== undefined)
    return {
      createdAt: id.sessionCreatedAt ?? null,
      lastActiveAt: id.lastActiveAt ?? null,
      signInMethod: id.signInMethod,
      secondFactor: id.secondFactor ?? null,
      secondFactorAt: id.secondFactorAt ?? null,
      providerMfa: id.providerMfa === true,
    };
  return (id.sessionID ? await sessionFactsOf(id.sessionID) : null) ?? UNKNOWN_SESSION;
}

/** Build AuthData for a known user (also used by switch-tenant and the dev seed). */
export async function authDataFor(
  id: Identified,
  scopeHeader: string | null,
  tenantHint: string | null = null,
  opsClaim: string | null = null,
): Promise<AuthData> {
  const userID = toPublicId("user", id.userUuid);
  // Sign-in by realm, step e: a session bound to an organization's or authority's host follows
  // that realm's policy (realm-policy.ts): ended when too old, idle or made the wrong way.
  const realmVerdict = await realmVerdictOf(id);
  // Sign-in by realm, step c: a session bound to an authority's host is an Oversight official's.
  // It has no tenant, grants or scope, never operator authority, and ignores X-Tenant-Hint and
  // X-Scope-Path; lib/principal-guard.ts keeps it off every academy endpoint. No longer a member
  // (or the authority suspended) = the session is dead.
  if (id.realmKind === "authority") {
    const authority =
      id.method !== "api_key" && !id.impersonationId && id.realmId
        ? await authorityPrincipalOf(userID, id.realmId)
        : null;
    if (!authority)
      throw coded.unauthenticated(
        "identity_invalid_or_missing_credentials",
        "invalid or missing credentials",
      );
    return {
      userID,
      personID: id.personID,
      method: id.method,
      sessionRef: sealSessionRef(id.sessionID),
      tenantID: null,
      principal: "authority",
      authority,
      realm: { kind: "authority", id: authority.authorityID },
      ...realmExtras(realmVerdict),
      operator: false,
      secondFactor: id.secondFactor ?? null,
      secondFactorAt: id.secondFactorAt ?? null,
      ssoStepUpAt: id.ssoStepUpAt ?? null,
      actingFor: null,
      activeScopePath: null,
      grants: [],
      grantedPaths: [],
      permissions: [],
      grantsVersion: 0,
    };
  }
  const realm =
    (id.realmKind === "academy" || id.realmKind === "organization") && id.realmId
      ? { kind: id.realmKind, id: id.realmId }
      : null;
  const support = await supportAccessOf(userID, id.impersonationId);
  const { actingFor, pinnedTenantId } = support;
  const apiKey = id.method === "api_key";
  // The member session lock (session-lock.ts, CTO 27 Nov 2026): a person's own session only —
  // never an API key or an Impersonation Session. lib/principal-guard.ts refuses a locked session
  // every endpoint but the `lock-open` ones. Read beside the rest (fails closed).
  const lockedP =
    !apiKey && !actingFor && id.sessionID
      ? memberSessionLocked({ sessionId: id.sessionID, secondFactorAt: id.secondFactorAt })
      : Promise.resolve(false);
  // ACA-2141: operator authority also needs the Ops Worker's signed claim for THIS user (identity/ops-claim.ts): a roster
  // member's console session, or a request that did not come through the Ops Worker, is not an Ops session.
  const opsAccess =
    support.operator && !apiKey ? opsAccessGranted(opsClaim, id.email ?? null) : null;
  if (opsAccess && !opsAccess.ok)
    warn("operator authority withheld: no valid Ops claim", { reason: opsAccess.reason });
  const operator = apiKey ? false : support.operator && (opsAccess?.ok ?? false);
  // The operator session policy (operator-session.ts): a roster member's own session keeps
  // operator authority only inside the operator maximum age and idle timeout, and only while
  // the account still has a second factor. Never computed for an API key or an Impersonation
  // Session (neither carries operator authority).
  // ACA-2764: and only once enrolment is complete (two factors plus unused backup codes). An
  // operator with one factor keeps the factor stamp (so this session can add the second one) but
  // the state reads `enrol`, which lib/support-access.ts refuses for every operator surface. An
  // idle or expired session says so first: unlock or sign in, then finish enrolment.
  const operatorPolicy =
    operator && !actingFor
      ? await Promise.all([
          operatorSessionInfo({
            sessionId: id.sessionID,
            createdAt: id.sessionCreatedAt,
            secondFactorAt: id.secondFactorAt,
          }),
          operatorEnrolmentOf(id.userUuid),
        ])
      : null;
  // A per-tab hint never moves an API key or a support session off its pinned academy.
  const hint =
    !apiKey && !pinnedTenantId && tenantHint && tenantHint !== id.activeTenantId
      ? tenantHint
      : null;
  // The academy is carried on in its one spelling (ACA-2769 e1v): public ids decode without regard
  // to case, so a hint or a session row in capitals names the same academy, and every comparison
  // made with AuthData.tenantID downstream (the removal's lock and session match among them) must
  // see the same string.
  const hintUuid = hint ? tryFromPublicId("tenant", hint) : null;
  const hinted =
    hint && hintUuid && (await membershipOf(userID, hint)) ? toPublicId("tenant", hintUuid) : null;
  const wantedTenant = pinnedTenantId ?? id.activeTenantId;
  const wantedUuid = wantedTenant ? tryFromPublicId("tenant", wantedTenant) : null;
  let tenantID: string | null = hinted;
  if (!tenantID && wantedTenant && wantedUuid) {
    const m = await membershipOf(userID, wantedTenant);
    tenantID = m ? toPublicId("tenant", wantedUuid) : null;
  }
  const sessionLocked = await lockedP;
  // A key whose creator is no longer an active member of its academy is dead.
  if (apiKey && !tenantID)
    throw coded.unauthenticated(
      "identity_invalid_or_missing_credentials",
      "invalid or missing credentials",
    );
  // ACA-2778: the realm in use judges the session whatever host it came from (realm-entry-rule.ts):
  // the organization's "single sign-on only" (r5) here, the active academy's own policy below.
  // Never an API key (the academy's own credential) or an Impersonation Session (the operator's
  // sign-in is not the member's; support access has its own grant).
  const facts = !apiKey && !actingFor ? await entryFactsOf(id) : null;
  const orgs = facts ? await orgEntriesFor(id.userUuid, facts.signInMethod) : null;
  let refused: { realm: SessionRealm; reason: EntryRefusal | "organization_sso_required" } | null =
    null;
  if (orgs?.refused.length) {
    const bound =
      id.realmKind === "organization" && id.realmId && orgs.refused.includes(id.realmId)
        ? id.realmId
        : null;
    const owning = !bound && tenantID ? await academyOrganizationOf(tenantID) : null;
    const accountId = bound ?? (owning && orgs.refused.includes(owning) ? owning : null);
    if (accountId)
      refused = {
        realm: { kind: "organization", id: accountId },
        reason: "organization_sso_required",
      };
  }
  // An organization owner's passkey kept in by break-glass: recorded once per session (or refused).
  for (const accountId of orgs?.breakGlass ?? [])
    await recordBreakGlassEntry(
      { kind: "organization", id: accountId },
      userID,
      id.sessionID,
      null,
    );
  const base = {
    userID,
    principal: "member" as const,
    ...(realm ? { realm } : {}),
    ...realmExtras(realmVerdict),
    personID: id.personID,
    method: id.method,
    sessionRef: sealSessionRef(id.sessionID),
    tenantID,
    operator,
    // Never inside an Impersonation Session: the operator's own sign-in is not the member's.
    // An operator whose account no longer has a factor loses the stamp (≤ 60 s, see above).
    secondFactor:
      actingFor || (operatorPolicy && !operatorPolicy[1].factor) ? null : (id.secondFactor ?? null),
    secondFactorAt:
      actingFor || (operatorPolicy && !operatorPolicy[1].factor)
        ? null
        : (id.secondFactorAt ?? null),
    // An organization realm's single sign-on step-up; never inside an Impersonation Session.
    ssoStepUpAt: actingFor ? null : (id.ssoStepUpAt ?? null),
    ...(operatorPolicy
      ? {
          operatorSession:
            operatorPolicy[0].state === "active" &&
            operatorPolicy[1].factor &&
            !operatorPolicy[1].complete
              ? { ...operatorPolicy[0], state: "enrol" }
              : operatorPolicy[0],
        }
      : {}),
    ...(sessionLocked ? { sessionLocked: true } : {}),
    // ACA-2769: a role changed since this token was issued; only the rotation answers it
    // (lib/principal-guard.ts). A person's own cookie or bearer session only.
    ...(id.rotationDue && !apiKey && !actingFor ? { sessionRotationDue: true } : {}),
    actingFor,
    ...(id.apiKeyAccess ? { apiKeyAccess: id.apiKeyAccess } : {}),
    ...(id.apiKeyId ? { apiKeyId: id.apiKeyId } : {}),
    ...(orgs?.refused.length ? { orgSignInRequired: orgs.refused } : {}),
  };
  /** No academy access: no tenant, grants or scope (personal endpoints still answer). */
  const withoutAcademy = (grantsVersion: number) => ({
    ...base,
    tenantID: null,
    activeScopePath: null,
    grants: [],
    grantedPaths: [],
    permissions: [],
    grantsVersion,
  });
  if (refused) {
    await noteRealmSignInRequired(refused.realm, userID, id.sessionID, refused.reason);
    return { ...withoutAcademy(0), realmSignInRequired: refused.realm };
  }
  if (!tenantID) return withoutAcademy(0);
  const activeTenant = tenantID;
  const [resolved, plan] = await Promise.all([
    iam.resolve({ userID, tenantID: activeTenant }),
    tenancy.planState({ tenantId: activeTenant }),
  ]);
  const suspended = plan.suspended ? { tenantStatus: "suspended" as const } : {};
  // Row 2.71: an unpaid academy past the read-only threshold is read-only for staff only.
  const readOnly =
    plan.readOnly || (plan.staffReadOnly === true && holdsStaffRole(resolved.grants));
  // A scoped API key never holds more than its creator, and only inside its scope and groups.
  const r = id.apiKeyScope
    ? {
        ...resolved,
        ...grantsForKey(userID, resolved.grants, resolved.grantedPaths, id.apiKeyScope),
      }
    : resolved;
  // ACA-2778: the active academy's own sign-in policy, on every host. A session bound to this
  // academy's own host skips it only when realmVerdictOf judged it (the academy opted in to its
  // policy); before opting in, realmVerdictOf judges nothing there and the academy's older
  // lifetime (security.session.maxAgeHours) still applies here. Refused: no academy access, and
  // the person is sent to the academy's sign-in, never moved in silently.
  const ownerGrant = r.grants.find((g) => g.role === "owner") ?? null;
  const judgedOnItsHost =
    realmVerdict !== null && id.realmKind === "academy" && id.realmId === activeTenant;
  const judged =
    facts && !judgedOnItsHost
      ? await academyEntryFor(activeTenant, facts, ownerGrant !== null)
      : null;
  if (judged && !judged.verdict.ok) {
    const academy = { kind: "academy", id: activeTenant };
    await noteRealmSignInRequired(academy, userID, id.sessionID, judged.verdict.reason);
    return { ...withoutAcademy(r.version), realmSignInRequired: academy };
  }
  const admitted = judged?.verdict.ok ? judged.verdict : null;
  if (judged?.idleJudged && id.sessionID && facts)
    void touchRealmSession(id.sessionID, facts.lastActiveAt);
  const stepUp = shorterStepUp(
    realmVerdict ? realmVerdict.stepUpMinutes : null,
    admitted ? admitted.stepUpMinutes : null,
  );
  const entryExtras = {
    ...(stepUp !== null ? { stepUpMinutes: stepUp } : {}),
    ...(realmVerdict?.factorDue === true || admitted?.factorDue === true
      ? { realmFactorDue: true }
      : {}),
  };
  /** An owner's break-glass entry is recorded before the request goes on (refused if it can't be). */
  const entered = async (out: AuthData): Promise<AuthData> => {
    if (admitted?.breakGlass && ownerGrant)
      await recordBreakGlassEntry({ kind: "academy", id: activeTenant }, userID, id.sessionID, {
        a: out,
        tenantId: activeTenant,
        scopePath: ownerGrant.scopePath,
      });
    return out;
  };
  // BL 3.1: past the academy's grace period without a second factor, the member keeps the
  // session but no academy access until they enrol (factor-enforcement.ts).
  if (
    !apiKey &&
    !actingFor &&
    (await factorEnrolmentDue(
      userID,
      activeTenant,
      r.grants.flatMap((g) => (g.role ? [g.role] : [])),
    ))
  )
    return entered({
      ...base,
      ...entryExtras,
      activeScopePath: null,
      grants: [],
      grantedPaths: [],
      permissions: [],
      grantsVersion: r.version,
      tenantReadOnly: readOnly,
      ...suspended,
      factorEnrolmentDue: true,
      // The role name only: `me` keeps answering "this is console staff" while they enrol.
      factorEnrolmentConsoleRole: consoleRoleOf(r.grants.map((g) => g.role)),
    });
  const activeScopePath =
    scopeHeader && isLtreePath(scopeHeader) && r.grantedPaths.some((g) => isWithin(scopeHeader, g))
      ? scopeHeader
      : null;
  // Inside an Impersonation Session without Special Allowance the Stripping List is removed
  // here and in every later check (lib/grants.ts) — spec 046, criterion 3.4.
  const permissions = resolvePermissions(
    toIamGrants({ userID, grants: r.grants, actingFor }),
    activeScopePath,
  ).list();
  return entered({
    ...base,
    ...entryExtras,
    activeScopePath,
    grants: r.grants,
    grantedPaths: r.grantedPaths,
    permissions: [...permissions],
    grantsVersion: r.version,
    // A trial that ended without a plan: writes are refused centrally (lib/read-only.ts).
    tenantReadOnly: readOnly,
    // An operator-suspended academy: every call is refused centrally (lib/read-only.ts).
    ...suspended,
  });
}

/**
 * Support access (spec 046). An Impersonation Session resolves to its Acting-For Marker — or is
 * refused (`unauthenticated`, "support access ended") once its grant was revoked or expired,
 * within the context cache's 3 s — and an academy grant pins the session to its academy. Outside
 * a session the Operator Flag comes from the roster only, never from a tenant role (5.2, 5.6);
 * inside one it is false: the operator acts as the member, nothing more.
 */
async function supportAccessOf(
  userID: string,
  impersonationId: string | null | undefined,
): Promise<{ operator: boolean; actingFor: ActingFor | null; pinnedTenantId: string | null }> {
  if (!impersonationId)
    return { operator: await isOperatorCached(userID), actingFor: null, pinnedTenantId: null };
  const ctx = await impersonationContextCached(impersonationId);
  if (!ctx.active || !ctx.actingFor || ctx.memberUserId !== userID)
    throw coded.unauthenticated("identity_session_ended", SESSION_ENDED);
  // ACA-3117: a support session ends with either account. Once the operator's or the member's
  // account is closed (merged away, erased, deletion asked), the session is refused from that
  // commit on, before support's own end of the row reaches it. Closed when it can't be read.
  if (await sessionPartyClosed([ctx.actingFor.operatorUserID, userID]))
    throw coded.unauthenticated("identity_session_ended", SESSION_ENDED);
  return { operator: false, actingFor: ctx.actingFor, pinnedTenantId: ctx.tenantId };
}

/** Whether any of a support session's accounts (public ids) is closed; an unreadable id counts. */
async function sessionPartyClosed(userIds: readonly string[]): Promise<boolean> {
  for (const id of userIds) {
    const uuid = tryFromPublicId("user", id);
    if (!uuid || (await closedAccount(uuid))) return true;
  }
  return false;
}

/** account-closed.ts `accountClosed`, where a failed read counts as closed (logged, never open). */
async function closedAccount(userUuid: string): Promise<boolean> {
  try {
    return await accountClosed(userUuid);
  } catch (e) {
    warn("account state unreadable; the credential is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    return true;
  }
}

/** The authHandler's body, exported for tests (which cannot send HTTP headers through clients). */
export async function resolveAuth(p: AuthParams): Promise<AuthData> {
  // An academy website is same-site with the API while it lives under academorix.com, and the
  // CORS list's `https://*.academorix.com` cannot exclude it (ADR-0021 §4). This handler also
  // runs for public (`auth: false`) endpoints, where `unauthenticated` means "anonymous": so a
  // site Origin is refused only when it carries a credential, and is anonymous otherwise; and a
  // hidden origin (`Origin: null`) never authenticates from the cookie (`apiOriginRule`).
  const rule = apiOriginRule(p);
  if (rule === "refuse")
    throw coded.permissionDenied("identity_site_origin_refused", SITE_ORIGIN_REFUSAL);
  if (rule === "anonymous")
    throw coded.unauthenticated(
      "identity_invalid_or_missing_credentials",
      "invalid or missing credentials",
    );
  let id: Identified | null;
  try {
    id = await identify(p);
  } catch (e) {
    warn("credential check failed", { error: e instanceof Error ? e.message : String(e) });
    id = null;
  }
  if (!id)
    throw coded.unauthenticated(
      "identity_invalid_or_missing_credentials",
      "invalid or missing credentials",
    );
  // ACA-2919: a credential issued before the member's every-academy stamp, or a JWT whose session
  // ended, is refused here, within 5 s of the end and closed when it can't be read. An
  // Impersonation Session follows support access's own rule (supportAccessOf).
  const stamps = await checkCredentialLive(id);
  // ACA-2769: an account that asked for deletion, was erased or was merged away answers to no
  // credential, whatever the switch above says (account-closed.ts): a JWT minted before the request,
  // or a session that raced it. An API key is refused by its own lookup (api-key-lookup.ts); an
  // Impersonation Session follows support access's rule. Closed when it can't be read.
  if (id.method !== "api_key" && !id.impersonationId && (await closedAccount(id.userUuid)))
    throw coded.unauthenticated("identity_session_ended", "the session ended; sign in again");
  const a = await authDataFor(
    id,
    p.scopePath?.trim() || null,
    p.tenantHint?.trim() || null,
    p.opsClaim?.trim() || null,
  );
  // An academy's stamp (removal, leaving, deprovisioning): the academy the credential names and
  // the one the request resolved to. The member's other academies are never touched.
  assertLiveInAcademy(stamps, id.issuedAt, [id.activeTenantId, a.tenantID]);
  // Ids only (ACA-2952 trace leak lane 1): Encore writes this answer into every auth span and every
  // x-encore-meta-authdata header, so nothing beyond AUTH_DATA_KEYS ever leaves the handler.
  return slimAuthData(a, AUTH_HANDLER_KEYS);
}

export const auth = authHandler<AuthParams, AuthData>(resolveAuth);

export const gateway = new Gateway({ authHandler: auth });
