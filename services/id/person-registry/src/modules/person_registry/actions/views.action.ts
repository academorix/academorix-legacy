import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import {
  effectiveLinkStatus,
  formatAcademorixId,
  LOOKUP_LIMIT,
  readShared,
  type PersonLink,
  type ShareableProfile,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { identity, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { recordAudit } from "../functions/audit-publish.function";
import { gate } from "../functions/gate.function";
import { getOrm } from "../../../database/orm";
import {
  LINK_SELECT,
  loadLink,
  mayDecide,
  registryGate,
  relationsOf,
  rootOf,
  tenantName,
  toLink,
  type LinkDbRow,
} from "./registry.action";

/*
 * The read models the screens use (the `PersonLinksApi` contract), over the same rows as
 * registry.ts:
 *
 *   overview   GET /person-registry/overview            the academy's sent + received links, its
 *                                                      own lookup log and the caller's lookup
 *                                                      allowance (console, person_links.view)
 *   shared     GET /person-registry/link-requests/:id/shared
 *                                                      sent + approved only; projected to the
 *                                                      granted fields; every read audited
 *   my ids     GET /person-registry/my-ids              the family's Academorix IDs + the requests
 *                                                      they decide (app)
 *
 * Cross-tenant rules (person-registry AGENTS.md): nothing about another academy's athlete is read
 * before the family approved, and then only the granted fields — the shared NAME on a sent link
 * goes through the same projection as the shared record. Names of the caller's own athletes and
 * colleagues come from people / identity under the caller's own tenant.
 */

// --- wire ---------------------------------------------------------------------------------------------

export interface PersonLinkViewWire {
  id: string;
  personId: string;
  requesterTenantId: string;
  requesterTenantName: string;
  requestedByUserId: string;
  requesterAthleteId: string | null;
  requestedFields: string[];
  purpose: string;
  /** Effective: a lapsed pending request reads "expired". */
  status: string;
  grantedFields: string[];
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedByUserId: string | null;
  endedAt: string | null;
  endedByUserId: string | null;
  version: number;
  displayId: string;
  direction: "sent" | "received";
  personName: string | null;
  athleteId: string | null;
  requestedByName: string | null;
  canReadShared: boolean;
  canWithdraw: boolean;
}

export interface LookupLogRowWire {
  at: string;
  byName: string;
  queriedHint: string;
  found: boolean;
  limited: boolean;
}

export interface PersonLinksOverviewWire {
  sent: PersonLinkViewWire[];
  received: PersonLinkViewWire[];
  lookups: LookupLogRowWire[];
  can: { request: boolean };
  limit: { max: number; remaining: number; windowMinutes: number };
}

export interface SharedRecordWire {
  personId: string;
  fields: string[];
  name?: { firstName: string; lastName: string };
  dateOfBirth?: string;
  photoUrl?: string | null;
  sportHistory?: {
    sportKey: string;
    academyName: string;
    team: string | null;
    from: string;
    to: string | null;
  }[];
  certificates?: { title: string; issuedOn: string; issuer: string }[];
}

export interface FamilyLinkRequestWire {
  id: string;
  athleteId: string;
  athleteName: string;
  displayId: string;
  requesterTenantName: string;
  purpose: string;
  requestedFields: string[];
  grantedFields: string[];
  status: string;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedBy: "self" | "guardians";
  canDecide: boolean;
  canRevoke: boolean;
}

export interface FamilyAcademorixIdsWire {
  people: { athleteId: string; name: string; personId: string; displayId: string }[];
  requests: FamilyLinkRequestWire[];
}

// --- helpers ------------------------------------------------------------------------------------------

type Caller = AuthData & { tenantID: string };

const may = (a: Caller, p: "person_links.view" | "person_links.request") =>
  a.grantedPaths.some((path) => can(a, p, path));

/** Names of the caller's own academy's athletes (people, the caller's tenant). */
async function ownAthleteNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  try {
    const r = await people.athleteSummaries({ ids: unique });
    return new Map(r.athletes.map((x) => [x.id, `${x.firstName} ${x.lastName}`.trim()]));
  } catch {
    return new Map();
  }
}

/** Names of the caller's colleagues (identity answers members of the caller's academy only). */
async function colleagueNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  try {
    const r = await identity.contacts({ userIds: unique });
    return new Map(r.contacts.map((c) => [c.userId, c.name])); // the e-mail is never read
  } catch {
    return new Map();
  }
}

/**
 * The home academy's shareable profile of one person — ONLY call after the link was checked as
 * approved; the result must go through `readShared` (granted fields only) before it leaves.
 */
async function homeProfile(r: LinkDbRow): Promise<ShareableProfile | null> {
  const homeTenantId = toPublicId("tenant", r.home_tenant_id);
  try {
    const p = await people.shareableProfile({
      homeTenantId,
      athleteId: toPublicId("athlete", r.home_athlete_id),
      academyName: await tenantName(homeTenantId),
    });
    return p as ShareableProfile;
  } catch {
    return null;
  }
}

function linkView(
  l: PersonLink,
  direction: "sent" | "received",
  extra: {
    personName: string | null;
    athleteId: string | null;
    requestedByName: string | null;
    canRequest: boolean;
  },
  now: Date,
): PersonLinkViewWire {
  const status = effectiveLinkStatus(l, now);
  return {
    id: l.id,
    personId: l.personId,
    requesterTenantId: l.requesterTenantId,
    requesterTenantName: l.requesterTenantName,
    requestedByUserId: l.requestedByUserId,
    requesterAthleteId: l.requesterAthleteId,
    requestedFields: [...l.requestedFields],
    purpose: l.purpose,
    status,
    grantedFields: [...l.grantedFields],
    createdAt: l.createdAt,
    expiresAt: l.expiresAt,
    decidedAt: l.decidedAt,
    decidedByUserId: l.decidedByUserId,
    endedAt: l.endedAt,
    endedByUserId: l.endedByUserId,
    version: l.version,
    displayId: formatAcademorixId(l.personId),
    direction,
    personName: extra.personName,
    athleteId: extra.athleteId,
    requestedByName: extra.requestedByName,
    canReadShared: direction === "sent" && status === "approved",
    canWithdraw:
      direction === "sent" && (status === "pending" || status === "approved") && extra.canRequest,
  };
}

// --- overview (console) -------------------------------------------------------------------------------

/** The academy's links (sent + received), its own lookup log and the caller's allowance. */
export const linksOverview = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/person-registry/overview" },
  async (): Promise<PersonLinksOverviewWire> =>
    guard(async () => {
      registryGate();
      const a = tenantCaller();
      await gate.requireModule("globalIds", a.tenantID);
      if (!may(a, "person_links.view"))
        throw coded.permissionDenied(
          "person_registry_missing_permission_person_links_view",
          "missing permission person_links.view",
        );
      const canRequest = may(a, "person_links.request");
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const now = new Date();
      const since = new Date(now.getTime() - LOOKUP_LIMIT.windowMs);
      const orm = await getOrm();
      const { sent, received, lookups, used } = await withGlobal(orm, async (em) => ({
        sent: await em.execute<LinkDbRow[]>(
          `${LINK_SELECT} WHERE l.requester_tenant_id = ? ORDER BY l.created_at DESC LIMIT 100`,
          [tenantUuid],
        ),
        received: await em.execute<LinkDbRow[]>(
          `${LINK_SELECT} WHERE p.home_tenant_id = ? AND l.requester_tenant_id <> ?
            ORDER BY l.created_at DESC LIMIT 100`,
          [tenantUuid, tenantUuid],
        ),
        lookups: await em.execute<
          {
            at: Date;
            user_id: string;
            queried_hint: string;
            found: boolean;
            limited: boolean;
          }[]
        >(
          `SELECT at, user_id::text AS user_id, queried_hint, found, limited FROM lookup_log
            WHERE tenant_id = ? ORDER BY at DESC LIMIT 50`,
          [tenantUuid],
        ),
        used: await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM lookup_log
            WHERE tenant_id = ? AND user_id = ? AND NOT limited AND at > ?`,
          [tenantUuid, fromPublicId("user", a.userID), since],
        ),
      }));

      // Received: our own athletes' names. Sent: only a name the family granted (projected).
      const ownNames = await ownAthleteNames(
        received.map((r) => toPublicId("athlete", r.home_athlete_id)),
      );
      const colleagues = await colleagueNames([
        ...sent.map((r) => toPublicId("user", r.requested_by)),
        ...lookups.map((r) => toPublicId("user", r.user_id)),
      ]);
      const sharedNames = new Map<string, string>();
      await Promise.all(
        sent.map(async (r) => {
          const l = toLink(r);
          if (effectiveLinkStatus(l, now) !== "approved" || !l.grantedFields.includes("name"))
            return;
          const profile = await homeProfile(r);
          const shared = profile ? readShared(l, profile, now) : null;
          if (shared?.name)
            sharedNames.set(l.id, `${shared.name.firstName} ${shared.name.lastName}`.trim());
        }),
      );

      return {
        sent: sent.map((r) => {
          const l = toLink(r);
          return linkView(
            l,
            "sent",
            {
              personName: sharedNames.get(l.id) ?? null,
              athleteId: null,
              requestedByName: colleagues.get(l.requestedByUserId) ?? null,
              canRequest,
            },
            now,
          );
        }),
        received: received.map((r) => {
          const l = toLink(r);
          const athleteId = toPublicId("athlete", r.home_athlete_id);
          return linkView(
            l,
            "received",
            {
              personName: ownNames.get(athleteId) ?? null,
              athleteId,
              requestedByName: null,
              canRequest,
            },
            now,
          );
        }),
        lookups: lookups.map((r) => ({
          at: new Date(r.at).toISOString(),
          byName: colleagues.get(toPublicId("user", r.user_id)) ?? "Unknown",
          queriedHint: r.queried_hint,
          found: r.found,
          limited: r.limited,
        })),
        can: { request: canRequest },
        limit: {
          max: LOOKUP_LIMIT.max,
          remaining: Math.max(0, LOOKUP_LIMIT.max - (used[0]?.n ?? 0)),
          windowMinutes: LOOKUP_LIMIT.windowMs / 60_000,
        },
      };
    }),
);

// --- the shared record (console) ----------------------------------------------------------------------

/** What the family shared on one of the caller's academy's approved links. Audited. */
export const sharedRecord = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/person-registry/link-requests/:id/shared",
  },
  async ({ id }: { id: string }): Promise<SharedRecordWire> =>
    guard(async () => {
      registryGate();
      const a = tenantCaller();
      await gate.requireModule("globalIds", a.tenantID);
      fromPublicId("personLink", id);
      if (!may(a, "person_links.view"))
        throw coded.permissionDenied(
          "person_registry_missing_permission_person_links_view",
          "missing permission person_links.view",
        );
      const orm = await getOrm();
      const r = await withGlobal(orm, (em) => loadLink(em, id));
      // Another academy's link (or a missing one) is indistinguishable from "nothing shared".
      if (!r || toPublicId("tenant", r.requester_tenant_id) !== a.tenantID)
        throw coded.notFound(
          "person_registry_nothing_is_shared_on_this_link",
          "nothing is shared on this link",
        );
      const l = toLink(r);
      const now = new Date();
      if (effectiveLinkStatus(l, now) !== "approved" || !l.grantedFields.length)
        throw coded.notFound(
          "person_registry_nothing_is_shared_on_this_link",
          "nothing is shared on this link",
        );
      const profile = await homeProfile(r);
      const shared = profile ? readShared(l, profile, now) : null;
      if (!shared)
        throw coded.notFound(
          "person_registry_nothing_is_shared_on_this_link",
          "nothing is shared on this link",
        );
      await recordAudit(a, a.tenantID, {
        action: "person_link.shared_read",
        scopePath: rootOf(a),
        target: { type: "person_link", id: l.id, label: `…${l.personId.slice(-4)}` },
        changes: [{ field: "fields", after: [...shared.fields], class: "internal" }],
      });
      return {
        // Field by field again (an allow-list — nothing spread from the projection).
        personId: shared.personId,
        fields: [...shared.fields],
        ...(shared.name ? { name: { ...shared.name } } : {}),
        ...(shared.dateOfBirth !== undefined ? { dateOfBirth: shared.dateOfBirth } : {}),
        ...(shared.photoUrl !== undefined ? { photoUrl: shared.photoUrl } : {}),
        ...(shared.sportHistory
          ? { sportHistory: shared.sportHistory.map((h) => ({ ...h })) }
          : {}),
        ...(shared.certificates
          ? { certificates: shared.certificates.map((c) => ({ ...c })) }
          : {}),
      };
    }),
);

// --- the family's IDs and requests (app) --------------------------------------------------------------

/** The caller's children (or themselves) with their Academorix IDs, and the requests they decide. */
export const myAcademorixIds = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/person-registry/my-ids" },
  async (): Promise<FamilyAcademorixIdsWire> =>
    guard(async () => {
      registryGate();
      const a = tenantCaller();
      await gate.requireModule("globalIds", a.tenantID);
      const rel = await relationsOf(a);
      const mine = [
        ...new Set([...(rel.childIds ?? []), ...(rel.athleteId ? [rel.athleteId] : [])]),
      ];
      if (!mine.length) return { people: [], requests: [] };
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const orm = await getOrm();
      const { persons, links } = await withGlobal(orm, async (em) => ({
        persons: await em.execute<{ id: string; home_athlete_id: string }[]>(
          `SELECT id, home_athlete_id::text AS home_athlete_id FROM persons
            WHERE home_tenant_id = ? AND home_athlete_id = ANY(?::uuid[])`,
          [tenantUuid, `{${mine.map((x) => fromPublicId("athlete", x)).join(",")}}`],
        ),
        links: await em.execute<LinkDbRow[]>(
          `${LINK_SELECT} WHERE p.home_tenant_id = ? ORDER BY l.created_at DESC LIMIT 200`,
          [tenantUuid],
        ),
      }));
      const decidable: LinkDbRow[] = [];
      for (const r of links) if (await mayDecide(a, r)) decidable.push(r);
      const names = await ownAthleteNames([
        ...persons.map((p) => toPublicId("athlete", p.home_athlete_id)),
        ...decidable.map((r) => toPublicId("athlete", r.home_athlete_id)),
      ]);
      const now = new Date();
      const order: Record<string, number> = { pending: 0, approved: 1 };
      const requests = decidable
        .map((r): FamilyLinkRequestWire => {
          const l = toLink(r);
          const athleteId = toPublicId("athlete", r.home_athlete_id);
          const status = effectiveLinkStatus(l, now);
          return {
            id: l.id,
            athleteId,
            athleteName: names.get(athleteId) ?? "",
            displayId: formatAcademorixId(l.personId),
            requesterTenantName: l.requesterTenantName,
            purpose: l.purpose,
            requestedFields: [...l.requestedFields],
            grantedFields: [...l.grantedFields],
            status,
            createdAt: l.createdAt,
            expiresAt: l.expiresAt,
            decidedAt: l.decidedAt,
            // mayDecide passed: the caller is the athlete themselves or one of their guardians.
            decidedBy: rel.athleteId === athleteId ? "self" : "guardians",
            canDecide: status === "pending",
            canRevoke: status === "pending" || status === "approved",
          };
        })
        .sort(
          (x, y) =>
            (order[x.status] ?? 2) - (order[y.status] ?? 2) ||
            y.createdAt.localeCompare(x.createdAt),
        );
      return {
        people: persons.map((p) => {
          const athleteId = toPublicId("athlete", p.home_athlete_id);
          return {
            athleteId,
            name: names.get(athleteId) ?? "",
            personId: p.id,
            displayId: formatAcademorixId(p.id),
          };
        }),
        requests,
      };
    }),
);
