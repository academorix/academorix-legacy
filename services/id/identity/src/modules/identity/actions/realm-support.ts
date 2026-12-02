import { toPublicId, tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";

import { caller } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import { db } from "../../../database/database";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { openSessionRef } from "./session-ref";

/*
 * What tenancy needs from identity for an organization's sign-in rules and for "my realms"
 * (sign-in by realm, AuthRealmStates E; owner decision option A, FIG-88). Internal only.
 *
 *   POST /internal/identity/organization-verified-domains  the organization's verified single
 *                                                          sign-on domains (guests are the
 *                                                          addresses on none of them)
 *   POST /internal/identity/organization-sessions/end      "Sign everyone out now": end these
 *                                                          people's sessions of THIS
 *                                                          organization's realms, but the one
 *                                                          the caller keeps
 *   GET  /internal/identity/my-authority-memberships       the CALLER's own officials' places:
 *                                                          the authority id and role word only
 */

/** The organization's verified single sign-on domains, lower case (none: no guests). */
export const organizationVerifiedDomains = api(
  { expose: false, method: "POST", path: "/internal/identity/organization-verified-domains" },
  async (req: { accountId: string }): Promise<{ domains: string[] }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId)) return { domains: [] };
      const rows = await db.queryAll<{ domain: string }>`
        SELECT d.domain FROM sso_domains d JOIN sso_connections c ON c.id = d.connection_id
        WHERE c.realm_kind = 'organization' AND c.realm_id = ${req.accountId}
          AND d.status = 'verified'
        ORDER BY d.domain`;
      return { domains: rows.map((r) => r.domain) };
    }),
);

interface EndSessionsRequest {
  /** acc_…: the organization whose owner or admin asked (recorded, never a filter). */
  accountId: string;
  /** usr_…: the actor, as tenancy checked them (owner or admin of the organization). */
  actorId: string;
  /** usr_… of the organization's members (tenancy reads them from account_members). */
  userIds: string[];
  /** ten_… of the organization's academies (tenancy): their hosts' sessions end too. */
  academyIds: string[];
  /**
   * The session the actor keeps (their current one: AuthData `sessionRef`, the opaque handle
   * identity/session-ref.ts opens; never the row id on the wire), or null to end it too.
   */
  keepSessionRef: string | null;
}

/** At most this many people per call (an organization's members; tenancy sends them all). */
const MAX_PEOPLE = 5000;

/**
 * End the organization's members' sessions now (tenancy `endOrganizationSessions`, owners and
 * admins only, audited there per academy). Better Auth sessions, realm hosts' child sessions and
 * desktop sessions are all `session` rows: deleting them signs each person out at their next
 * request. Only sessions of this organization's realms (CTO ruling b; org-sign-out-scope.ts, the
 * same rule as the SQL below): its own host, its academies' hosts, and platform sessions (no
 * realm). An authority's session, and a session on another organization's or academy's host,
 * survive. The kept session must be the actor's own; any other id keeps nothing.
 */
export const endOrganizationMemberSessions = api(
  { expose: false, method: "POST", path: "/internal/identity/organization-sessions/end" },
  async (req: EndSessionsRequest): Promise<{ ended: number }> =>
    guard(async () => {
      const uuids = [
        ...new Set(
          req.userIds
            .slice(0, MAX_PEOPLE)
            .map((id) => tryFromPublicId("user", id))
            .filter((u): u is string => u !== null),
        ),
      ];
      if (uuids.length === 0) return { ended: 0 };
      const actorUuid = tryFromPublicId("user", req.actorId);
      // Kept only when it is the actor's own live session (never someone else's by id).
      const keepId = openSessionRef(req.keepSessionRef);
      const keep =
        keepId && actorUuid
          ? ((
              await db.queryRow<{ id: string }>`
                SELECT id FROM "session" WHERE id = ${keepId} AND "userId" = ${actorUuid}`
            )?.id ?? null)
          : null;
      const academyIds = [
        ...new Set(
          (req.academyIds ?? [])
            .slice(0, MAX_PEOPLE)
            .filter((id) => tryFromPublicId("tenant", id) !== null),
        ),
      ];
      const ended = await db.queryAll<{ id: string }>`
        DELETE FROM "session"
        WHERE "userId" = ANY(${uuids}::text[]) AND (${keep}::text IS NULL OR id <> ${keep})
          AND (
            "realmKind" IS NULL
            OR ("realmKind" = 'organization' AND "realmId" = ${req.accountId})
            OR ("realmKind" = 'academy' AND "realmId" = ANY(${academyIds}::text[]))
          )
        RETURNING id`;
      await recordSecurityEvent({
        action: "organization.sessions_ended",
        actorId: req.actorId,
        realm: { kind: "organization", id: req.accountId },
        details: { people: uuids.length, sessions: ended.length, keptOwn: keep !== null },
      });
      info("organization sessions ended", {
        accountId: req.accountId,
        people: uuids.length,
        sessions: ended.length,
      });
      return { ended: ended.length };
    }),
);

export interface MyAuthorityMembershipWire {
  /** aut_… */
  authorityId: string;
  /** The official's role word key (`inspector`, `chairman` …). */
  role: string;
}

/**
 * The calling person's own active places in authorities, read from their session's user id
 * (AuthData), never from input: listed without an authority session, and nothing of the
 * authority's (no reach, offices, areas, admin flag) leaves.
 */
export const myAuthorityMemberships = api(
  { expose: false, auth: true, method: "GET", path: "/internal/identity/my-authority-memberships" },
  async (): Promise<{ memberships: MyAuthorityMembershipWire[] }> =>
    guard(async () => {
      const a = caller();
      const rows = await db.queryAll<{ authority_id: string; role: string }>`
        SELECT authority_id, role FROM authority_members
        WHERE user_id = ${a.userID} AND status = 'active'
        ORDER BY created_at`;
      return {
        memberships: rows.map((r) => ({
          authorityId: toPublicId("authority", r.authority_id),
          role: r.role,
        })),
      };
    }),
);
