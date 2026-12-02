/**
 * @file realm-entry.ts
 * @description What the realm entry rule (realm-entry-rule.ts, ACA-2778) reads and records: the
 * session's facts, the active academy's policy and older lifetime, the person's strict
 * organizations (r5's rule, judged per request), and the once-per-session records of a break-glass
 * entry and of a session sent to its realm's sign-in. The authHandler (auth.ts) and `switchTenant`
 * (api.ts) call it; the rule itself is pure.
 *
 * Failure: the academy policy reads never throw (last known values or the academy's older settings
 * apply, sign-in-policy.ts). The organization read is cached 30 s per person and way in, and while
 * tenancy can't answer the last value up to an hour old applies; past that the request is refused
 * ("try again"), never let through, as r5 refuses a sign-in it can't judge.
 */
import { createHash } from "node:crypto";

import type { SignInPolicy } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import type { AuthData, SessionRealm } from "../../../../../../platform/service-kit/auth-data";
import { recordAudit } from "../functions/audit-publish.function";
import { db } from "../../../database/database";
import { liveOrgSsoDeps, strictRolesOf } from "./org-sso-sign-in";
import type { OrgSsoAcademyRole, OrgSsoMembership } from "./org-sso-rule";
import {
  academyEntry,
  attemptOfSession,
  orgEntries,
  type AcademyEntryVerdict,
  type EntryRefusal,
  type OrgEntries,
} from "./realm-entry-rule";
import { academyRealmPolicy } from "../services/realm-policy.service";
import type { RealmSessionFacts } from "./realm-session-rule";
import { academySessionMaxAgeHours } from "../../security/services/security-settings.service";
import {
  recordSecurityEvent,
  recordSecurityEventOrThrow,
} from "../../security/services/security-events-store.service";

/** What the entry checks read (tests pin them). */
export interface RealmEntryDeps {
  /** The academy's opted-in policy as judged on its hosts, or null (older settings). */
  academyPolicy(tenantId: string): Promise<SignInPolicy | null>;
  /** The academy's own older session lifetime in hours. */
  academyMaxAgeHours(tenantId: string): Promise<number>;
  /** The person's strict organization memberships and forbidden academy roles, or null for none. */
  orgRoles(
    userUuid: string,
  ): Promise<{ memberships: OrgSsoMembership[]; academyRoles: OrgSsoAcademyRole[] } | null>;
  /** The organization (acc_…) an academy (ten_…) belongs to, or null. */
  academyOrganization(tenantId: string): Promise<string | null>;
}

export const liveRealmEntryDeps: RealmEntryDeps = {
  academyPolicy: academyRealmPolicy,
  academyMaxAgeHours: academySessionMaxAgeHours,
  orgRoles: (userUuid) => strictRolesOf(userUuid, liveOrgSsoDeps),
  academyOrganization: async (tenantId) =>
    (await tenancy.academyOrganizations({ tenantIds: [tenantId] })).academies.find(
      (a) => a.tenantId === tenantId,
    )?.accountId ?? null,
};

let deps: RealmEntryDeps = liveRealmEntryDeps;

/**
 * Tests pin what the entry checks read (null puts the live reads back) and forget the cache.
 *
 * @param d - The reads to use, or null for the live ones.
 */
export const setRealmEntryDepsForTests = (d: RealmEntryDeps | null): void => {
  deps = d ?? liveRealmEntryDeps;
  orgCache.clear();
  noted.clear();
  recorded.clear();
};

/** A session's facts and the realm its host binds it to. */
export interface SessionEntryFacts extends RealmSessionFacts {
  realmKind: string | null;
  realmId: string | null;
}

const iso = (d: Date | string | null | undefined): string | null =>
  d ? new Date(d).toISOString() : null;

/**
 * The facts of a live session, read from its row (a JWT's `sid`, or `switchTenant`'s session), or
 * null when it ended.
 *
 * @param sessionId - The Better Auth session id.
 * @returns The facts, or null.
 */
export async function sessionFactsOf(sessionId: string): Promise<SessionEntryFacts | null> {
  const row = await db.queryRow<{
    createdAt: Date | null;
    lastActiveAt: Date | null;
    signInMethod: string | null;
    secondFactor: string | null;
    secondFactorAt: Date | null;
    providerMfa: boolean | null;
    realmKind: string | null;
    realmId: string | null;
  }>`
    SELECT "createdAt", "lastActiveAt", "signInMethod", "secondFactor", "secondFactorAt",
           "providerMfa", "realmKind", "realmId"
    FROM "session" WHERE id = ${sessionId} AND "expiresAt" > now()`;
  if (!row) return null;
  return {
    createdAt: iso(row.createdAt),
    lastActiveAt: iso(row.lastActiveAt),
    signInMethod: row.signInMethod,
    secondFactor: row.secondFactor,
    secondFactorAt: iso(row.secondFactorAt),
    providerMfa: row.providerMfa === true,
    realmKind: row.realmKind,
    realmId: row.realmId,
  };
}

/** The facts of a session nothing is known about (an ended session, a JWT with no `sid`). */
export const UNKNOWN_SESSION: RealmSessionFacts = {
  createdAt: null,
  lastActiveAt: null,
  signInMethod: null,
  secondFactor: null,
  secondFactorAt: null,
  providerMfa: false,
};

const ORG_TTL_MS = 30_000;
const ORG_STALE_MS = 3_600_000;
const orgCache = new Map<string, { at: number; entries: OrgEntries }>();
const NONE: OrgEntries = { refused: [], breakGlass: [] };

/**
 * r5's organization rule judged for an existing session: the organizations that refuse it and those
 * it enters by break-glass. Cached 30 s per person and way in.
 *
 * @param userUuid - The Better Auth user id.
 * @param signInMethod - The session's recorded way in.
 * @returns The refused and break-glass organizations.
 * @throws When tenancy can't answer and nothing read in the last hour stands in.
 */
export async function orgEntriesFor(
  userUuid: string,
  signInMethod: string | null,
): Promise<OrgEntries> {
  const key = `${userUuid}:${signInMethod ?? ""}`;
  const hit = orgCache.get(key);
  if (hit && Date.now() - hit.at < ORG_TTL_MS) return hit.entries;
  try {
    const roles = await deps.orgRoles(userUuid);
    const entries = roles
      ? orgEntries(attemptOfSession(signInMethod), roles.memberships, roles.academyRoles)
      : NONE;
    if (orgCache.size > 10_000) orgCache.clear();
    orgCache.set(key, { at: Date.now(), entries });
    return entries;
  } catch (e) {
    warn("organization sign-in rule unavailable", { error: e instanceof Error ? e.name : "error" });
    if (hit && Date.now() - hit.at < ORG_STALE_MS) return hit.entries;
    throw new Error("organization_sign_in_rule_unavailable", { cause: e });
  }
}

/**
 * The organization an academy belongs to, asked only when the session is refused somewhere.
 *
 * @param tenantId - The academy (ten_…).
 * @returns Its organization (acc_…), or null.
 */
export const academyOrganizationOf = (tenantId: string): Promise<string | null> =>
  deps.academyOrganization(tenantId);

/**
 * The academy entry verdict for a session in `tenantId`.
 *
 * @param tenantId - The active academy (ten_…).
 * @param facts - The session's facts.
 * @param owner - The caller holds the academy's owner role.
 * @returns The verdict, and whether the academy judges idleness (an opted-in policy).
 */
export async function academyEntryFor(
  tenantId: string,
  facts: RealmSessionFacts,
  owner: boolean,
): Promise<{ verdict: AcademyEntryVerdict; idleJudged: boolean }> {
  const [policy, olderMaxAgeHours] = await Promise.all([
    deps.academyPolicy(tenantId),
    deps.academyMaxAgeHours(tenantId),
  ]);
  return {
    verdict: academyEntry({ policy, olderMaxAgeHours, facts, owner }),
    idleJudged: policy !== null,
  };
}

/** A value-free tag for a session in records (never its id or token). */
export const sessionTag = (sessionId: string | null): string =>
  sessionId ? createHash("sha256").update(sessionId).digest("hex").slice(0, 16) : "none";

const NOTE_MS = 10 * 60_000;
const noted = new Map<string, number>();

/**
 * Record that a session was sent to a realm's sign-in (at most once per session and realm every
 * ten minutes in this process; best effort, ids and the reason only).
 *
 * @param realm - The realm whose sign-in the session needs.
 * @param userId - The person (usr_…).
 * @param sessionId - The session, for the tag.
 * @param reason - Why: too old, idle, the way it was made, or the organization's rule.
 */
export async function noteRealmSignInRequired(
  realm: SessionRealm,
  userId: string,
  sessionId: string | null,
  reason: EntryRefusal | "organization_sso_required",
): Promise<void> {
  const key = `${sessionTag(sessionId)}:${realm.kind}:${realm.id}`;
  const at = noted.get(key);
  if (at && Date.now() - at < NOTE_MS) return;
  if (noted.size > 10_000) noted.clear();
  noted.set(key, Date.now());
  await recordSecurityEvent({
    action: "session.realm_sign_in_required",
    subjectId: userId,
    realm,
    details: { reason },
  });
}

const recorded = new Set<string>();

/** Where an academy break-glass entry's audit line goes. */
export interface BreakGlassAudit {
  /** The AuthData the request acts with. */
  a: AuthData;
  /** The academy (ten_…). */
  tenantId: string;
  /** The academy's root path (the owner grant's scope). */
  scopePath: string;
}

/**
 * Record a break-glass entry once per session and realm: a `sign_in.break_glass` security event,
 * plus an audit line in the academy (academy) or the organization's academies (organization), whose
 * other owners and admins are also told. The record is the condition of the entry: when it can't be
 * written this throws and the request is refused.
 *
 * @param realm - The academy or organization entered.
 * @param userId - The owner (usr_…).
 * @param sessionId - The session, for the tag.
 * @param audit - The academy's audit target (academy entries only).
 */
export async function recordBreakGlassEntry(
  realm: SessionRealm,
  userId: string,
  sessionId: string | null,
  audit: BreakGlassAudit | null,
): Promise<void> {
  const tag = sessionTag(sessionId);
  const key = `${tag}:${realm.kind}:${realm.id}`;
  if (recorded.has(key)) return;
  const seen = await db.queryRow<{ one: number }>`
    SELECT 1 AS one FROM security_events
    WHERE action = 'sign_in.break_glass' AND realm_kind = ${realm.kind} AND realm_id = ${realm.id}
      AND actor_id = ${userId} AND details->>'session' = ${tag}
    LIMIT 1`;
  if (!seen) {
    await recordSecurityEventOrThrow({
      action: "sign_in.break_glass",
      actorId: userId,
      realm,
      details: { method: "passkey", session: tag, via: "realm_entry" },
    });
    const at = new Date().toISOString();
    if (audit)
      await recordAudit(audit.a, audit.tenantId, {
        action: "academy.break_glass_entry",
        scopePath: audit.scopePath,
        target: { type: "user", id: userId },
        dedupeKey: `break_glass:${tag}:${audit.tenantId}`,
      });
    else if (realm.kind === "organization") {
      await tenancy.recordOrganizationBreakGlass({ accountId: realm.id, userId, at });
      await tenancy
        .alertOrganizationBreakGlass({ accountId: realm.id, userId, at })
        .catch((e: unknown) =>
          warn("break-glass alert not sent", { error: e instanceof Error ? e.name : "error" }),
        );
    }
  }
  if (recorded.size > 10_000) recorded.clear();
  recorded.add(key);
}
