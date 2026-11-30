/**
 * @file dsl-nominations.ts
 * @description Naming the safeguarding lead (ACA-2881, CTO ruling 30 Nov). The restricted `dsl`
 * role can't be given through `createGrant` by anyone who doesn't hold it, so an academy that has
 * no lead had no way to name one and could not go live. These endpoints are that way, and the
 * only one:
 *
 *   GET  /iam/safeguarding-lead                                   owners / admins: the open offer,
 *                                                                  whether they may ask, and who
 *   POST /iam/safeguarding-lead/nominations                       ask ANOTHER active staff member
 *   PUT  /iam/safeguarding-lead/nominations/:id/cancel            the person who asked, or any
 *                                                                  other owner or admin
 *   GET  /iam/safeguarding-lead/offer                             the person asked: their offer
 *   POST /iam/safeguarding-lead/offer/:id/accept                  the person asked, own session,
 *                                                                  fresh second factor
 *   POST /iam/safeguarding-lead/offer/:id/decline                 the person asked
 *
 * Asking needs `iam.grants.manage` on the academy root, in the member's own session (never a
 * support session). The rules (self, round trip, one open offer at a time) are
 * dsl-nominations-rules.ts. Nothing changes until the person asked accepts: then, and only then,
 * they receive the `dsl` grant on the root (`grant.given`, `iam.grant-changed`), which puts them
 * on safety's lead rota, and the go-live `safeguarding_lead` requirement reads that rota. The
 * person who asked never gains a safeguarding permission. An offer ends after 7 days.
 *
 * Every write takes an idempotency key, is audited with ids and the outcome only (never a case or
 * a child), and tells every owner and admin in-app (`account.safeguarding_lead_nomination`), plus
 * the person asked when it is offered or cancelled. Tenant and member come from AuthData; the
 * table is RLS ENABLE + FORCE (migration 9). Raw SQL on uuids, like staff invites.
 *
 * Purpose: the dedicated endpoints that name the safeguarding lead (ask, cancel, answer).
 * Boundary: never through createGrant; never a self path; the asker never gains a safeguarding
 * permission; tenant and member only from AuthData; ids and outcomes only in audit and notices.
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov, option c); services/platform/iam/AGENTS.md.
 */
import { safeguardingLeadNominationIntents, type SafeguardingLeadChange } from "@academorix/domain";
import { resolvePermissions } from "@academorix/iam";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { UniqueConstraintViolationException, type EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { identity, notifications, tenancy } from "~encore/clients";

import type { AuditInput } from "../../lib/audit";
import type { AuthData, GrantData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { toIamGrants } from "../../lib/grants";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { sendIntents } from "../../lib/notify-intents";
import { requireFreshSecondFactor } from "../../lib/step-up";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { isCustomRole } from "./custom-roles-core";
import {
  DSL_ROLE,
  effectiveStatus,
  expiresAtFrom,
  holdsDslRole,
  isActiveStaff,
  isRoundTrip,
  nominationRefusal,
  type GrantFact,
  type NominationFact,
  type NominationRefusal,
  type NominationStatus,
} from "./dsl-nominations-rules";
import { publishGrant } from "./events";
import { assertStaffLoginRoom } from "./founder";
import { bumpVersion } from "./grants";
import { getOrm } from "./orm";

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** One offer, as owners and admins see it. Names come from identity per request, never stored. */
export interface DslNominationWire {
  /** `dsn_…` */
  id: string;
  nomineeUserId: string;
  nomineeName: string;
  nominatedByUserId: string;
  nominatedByName: string;
  /** pending | accepted | declined | cancelled | expired */
  status: NominationStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

/** A staff member who may be asked now (the server's answer; the console never works it out). */
export interface DslCandidateWire {
  userId: string;
  name: string;
}

/** `GET /iam/safeguarding-lead`: what the requirements centre's drawer shows. */
export interface SafeguardingLeadWire {
  /** The caller may ask someone (an owner or admin in their own session). */
  canNominate: boolean;
  /** The academy's open offer, if any (one at a time). */
  open: DslNominationWire | null;
  /** Who may be asked now; empty unless `canNominate`. */
  candidates: DslCandidateWire[];
}

/** One offer, as the person asked sees it. */
export interface DslOfferWire {
  id: string;
  nominatedByName: string;
  status: NominationStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

/** At most this many staff are offered as candidates (an academy's staff list is far smaller). */
export const CANDIDATES_MAX = 500;

/** The member names the console shows; an unknown id reads as a plain word. */
const FALLBACK_NAME = "Staff member";

interface NominationRow {
  id: string;
  nominee_user_id: string;
  nominated_by: string;
  status: NominationStatus;
  created_at: Date;
  expires_at: Date;
  decided_at: Date | null;
}

const COLS = `id::text AS id, nominee_user_id::text AS nominee_user_id,
  nominated_by::text AS nominated_by, status, created_at, expires_at, decided_at`;

/** A stored row as the rules read it (public ids). */
const factOf = (r: NominationRow): NominationFact => ({
  id: toPublicId("dslNomination", r.id),
  nominatedBy: toPublicId("user", r.nominated_by),
  nomineeUserId: toPublicId("user", r.nominee_user_id),
  status: r.status,
  expiresAt: new Date(r.expires_at),
});

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

function nominationWire(
  r: NominationRow,
  names: Map<string, string>,
  now: Date,
): DslNominationWire {
  const f = factOf(r);
  return {
    id: f.id,
    nomineeUserId: f.nomineeUserId,
    nomineeName: names.get(f.nomineeUserId) ?? FALLBACK_NAME,
    nominatedByUserId: f.nominatedBy,
    nominatedByName: names.get(f.nominatedBy) ?? FALLBACK_NAME,
    status: effectiveStatus(f, now),
    createdAt: new Date(r.created_at).toISOString(),
    expiresAt: new Date(r.expires_at).toISOString(),
    decidedAt: iso(r.decided_at),
  };
}

function offerWire(r: NominationRow, names: Map<string, string>, now: Date): DslOfferWire {
  const w = nominationWire(r, names, now);
  return {
    id: w.id,
    nominatedByName: w.nominatedByName,
    status: w.status,
    createdAt: w.createdAt,
    expiresAt: w.expiresAt,
    decidedAt: w.decidedAt,
  };
}

/** Display names for public user ids, from identity (never stored here). */
async function namesOf(userIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const { users } = await identity.userDirectory({ userIds: ids });
  return new Map(users.map((u) => [u.userId, u.name]));
}

/** Every offer of the academy `em` is bound to (RLS), newest first. */
async function loadRows(em: EntityManager): Promise<NominationRow[]> {
  return em.execute<NominationRow[]>(
    `SELECT ${COLS} FROM dsl_nominations ORDER BY created_at DESC, id DESC`,
  );
}

/**
 * Every offer of the caller's academy, as the rules read them: `createGrant` (endpoints.ts) applies the
 * same round-trip rule to a direct `dsl` grant.
 */
export async function academyNominations(a: { tenantID: string }): Promise<NominationFact[]> {
  return withTenant(await getOrm(), a, async (em) => (await loadRows(em)).map(factOf));
}

/** Close the offers that ran out (still `pending` in storage) as `expired`, at their end. */
async function closeExpired(em: EntityManager): Promise<void> {
  await em.execute(
    `UPDATE dsl_nominations SET status = 'expired', decided_at = expires_at
      WHERE status = 'pending' AND expires_at <= now()`,
  );
}

/** One academy's offers are written one at a time (transaction-scoped lock). */
async function lockAcademy(em: EntityManager, tenantUuid: string): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `dsl-nominations:${tenantUuid}`,
  ]);
}

interface GrantSqlRow {
  id: string;
  subject_user_id: string;
  role: string | null;
  permission: string | null;
  scope_path: string;
  conditions: string[];
  starts_at: Date | null;
  expires_at: Date | null;
  revoked_at: Date | null;
}

/** A user's grants in the academy `em` is bound to (revoked ones too, for the facts). */
async function grantsOf(em: EntityManager, userId: string): Promise<GrantSqlRow[]> {
  return em.execute<GrantSqlRow[]>(
    `SELECT id::text AS id, subject_user_id::text AS subject_user_id, role, permission,
            scope_path::text AS scope_path, conditions, starts_at, expires_at, revoked_at
       FROM grants WHERE subject_user_id = ?::uuid`,
    [fromPublicId("user", userId)],
  );
}

const grantFact = (g: GrantSqlRow): GrantFact => ({
  role: g.role,
  startsAt: g.starts_at ? new Date(g.starts_at) : null,
  expiresAt: g.expires_at ? new Date(g.expires_at) : null,
  revokedAt: g.revoked_at ? new Date(g.revoked_at) : null,
});

/**
 * Whether `userId` still holds `iam.grants.manage` on the root. Built-in roles only: a custom role
 * never carries it (ADR 0032), so it is left out rather than expanded here.
 */
function managesAccess(userId: string, grants: readonly GrantSqlRow[], rootPath: string): boolean {
  const data: GrantData[] = grants
    .filter((g) => !g.revoked_at && !isCustomRole(g.role))
    .map((g) => ({
      id: toPublicId("grant", g.id),
      role: g.role,
      permission: g.permission,
      scopePath: g.scope_path,
      conditions: [...g.conditions],
      startsAt: iso(g.starts_at),
      expiresAt: iso(g.expires_at),
    }));
  return resolvePermissions(toIamGrants({ userID: userId, grants: data }), rootPath).has(
    "iam.grants.manage",
  );
}

/** Every owner and admin of the academy `em` is bound to, with a grant in force. */
async function ownersAndAdmins(em: EntityManager): Promise<string[]> {
  const rows = await em.execute<{ user_id: string }[]>(
    `SELECT DISTINCT subject_user_id::text AS user_id FROM grants
      WHERE role IN ('owner', 'admin') AND revoked_at IS NULL
        AND (starts_at IS NULL OR starts_at <= now())
        AND (expires_at IS NULL OR expires_at > now())`,
  );
  return rows.map((r) => toPublicId("user", r.user_id));
}

/** The refusal for a rule, with its stable code. */
function refuse(r: NominationRefusal): never {
  if (r === "self")
    throw coded.failedPrecondition(
      "iam_dsl_self_nomination",
      "You can't name yourself the safeguarding lead. Ask another staff member.",
    );
  if (r === "round_trip")
    throw coded.failedPrecondition(
      "iam_dsl_round_trip",
      "This person asked you, or someone who asked you, to be the safeguarding lead, or has a request of their own open. Ask someone else.",
    );
  throw coded.failedPrecondition(
    "iam_dsl_nomination_pending",
    "A request is already waiting for an answer. Cancel it first.",
  );
}

const notStaff = () =>
  coded.notFound(
    "iam_dsl_nominee_not_staff",
    "Only an active staff member of this academy can be the safeguarding lead",
  );

const nominationNotFound = () =>
  coded.notFound("iam_dsl_nomination_not_found", "That request was not found");

/** The refusal for an offer that is no longer open (expired, or already answered). */
function closed(status: NominationStatus): never {
  if (status === "expired")
    throw coded.failedPrecondition(
      "iam_dsl_nomination_expired",
      "This request ran out after 7 days. Ask for a new one.",
    );
  throw coded.failedPrecondition(
    "iam_dsl_nomination_closed",
    "This request was already answered or cancelled",
  );
}

/** Tell every owner and admin (and the person asked, for an offer or a cancel). Best effort. */
async function tellAcademy(
  admins: readonly string[],
  change: SafeguardingLeadChange,
  row: { id: string; nomineeUserId: string },
  nomineeName: string,
): Promise<void> {
  await sendIntents(
    (r, o) => notifications.emitIntents(r, o),
    safeguardingLeadNominationIntents({
      nominationId: row.id,
      change,
      nomineeUserId: row.nomineeUserId,
      nomineeName,
      adminUserIds: admins,
      at: new Date().toISOString(),
    }),
    "iam",
  );
}

/**
 * The audit line of one change of an offer, minus its action and scope (each handler names its own
 * action literally): ids and the outcome only, never a name, a case or a child.
 */
function nominationAudit(
  f: NominationFact,
  before: NominationStatus | null,
  after: NominationStatus,
  idempotencyKey: string,
): Pick<AuditInput, "target" | "changes" | "idempotencyKey"> {
  return {
    target: { type: "dsl_nomination", id: f.id, label: DSL_ROLE },
    changes: [
      { field: "nomineeUserId", after: f.nomineeUserId, class: "internal" },
      { field: "nominatedBy", after: f.nominatedBy, class: "internal" },
      { field: "status", before, after, class: "public" },
    ],
    idempotencyKey,
  };
}

/** Owners and admins in their own session may ask (`iam.grants.manage` on the root). */
const mayNominate = (a: AuthData, rootPath: string): boolean =>
  !a.actingFor && can(a, "iam.grants.manage", rootPath);

/**
 * The drawer's answer: the academy's open offer, whether the caller may ask, and who may be asked
 * now (active staff who are not the caller, not already a lead, and not upstream of the caller).
 * Owners and admins (`iam.grants.view` on the root).
 */
export const safeguardingLead = api(
  { expose: true, auth: true, method: "GET", path: "/iam/safeguarding-lead" },
  async (): Promise<SafeguardingLeadWire> =>
    guard(async () => {
      const a = tenantCaller();
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.view", root.path);
      const canNominate = mayNominate(a, root.path);
      const now = new Date();
      const { rows, staff } = await withTenant(await getOrm(), a, async (em) => {
        const all = await loadRows(em);
        const grants = canNominate
          ? await em.execute<GrantSqlRow[]>(
              `SELECT id::text AS id, subject_user_id::text AS subject_user_id, role, permission,
                      scope_path::text AS scope_path, conditions, starts_at, expires_at, revoked_at
                 FROM grants WHERE role IS NOT NULL AND revoked_at IS NULL`,
            )
          : [];
        return { rows: all, staff: grants };
      });
      const facts = rows.map(factOf);
      const open = rows.find((r) => effectiveStatus(factOf(r), now) === "pending") ?? null;
      const byUser = new Map<string, GrantFact[]>();
      for (const g of staff) {
        const id = toPublicId("user", g.subject_user_id);
        const list = byUser.get(id) ?? [];
        list.push(grantFact(g));
        byUser.set(id, list);
      }
      const eligible = [...byUser.entries()]
        .filter(
          ([id, grants]) =>
            id !== a.userID &&
            isActiveStaff(grants, now) &&
            !holdsDslRole(grants, now) &&
            !isRoundTrip({ giver: a.userID, subject: id, nominations: facts, now }),
        )
        .map(([id]) => id)
        .slice(0, CANDIDATES_MAX);
      const names = await namesOf([
        ...eligible,
        ...(open ? [factOf(open).nomineeUserId, factOf(open).nominatedBy] : []),
      ]);
      return {
        canNominate,
        open: open ? nominationWire(open, names, now) : null,
        candidates: eligible
          .map((userId) => ({ userId, name: names.get(userId) ?? FALLBACK_NAME }))
          .sort((x, y) => x.name.localeCompare(y.name)),
      };
    }),
);

/**
 * Ask another active staff member to be the safeguarding lead. Nothing is given until they
 * accept. Refused: the caller themself, a round trip, an open offer already in the academy, someone
 * who is not active staff, someone who is already a lead, and any support session.
 */
export const nominateSafeguardingLead = api(
  { expose: true, auth: true, method: "POST", path: "/iam/safeguarding-lead/nominations" },
  async (req: Idem & { nomineeUserId: string }): Promise<DslNominationWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.nomineeUserId);
      // Authorise before the helper (C-37): a replay never runs the callback.
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      if (a.actingFor)
        throw coded.permissionDenied(
          "iam_dsl_support_session",
          "The safeguarding lead is named by the academy's own owner or admin, never under support access",
        );
      if (req.nomineeUserId === a.userID) refuse("self");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "nominateSafeguardingLead",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the refusals below are the offer's own rules.
          const { member } = await identity.memberCheck({
            userId: req.nomineeUserId,
            tenantId: a.tenantID,
          });
          if (!member) throw notStaff();
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const now = new Date();
          const { row, admins } = await withTenant(await getOrm(), a, async (em) => {
            await lockAcademy(em, tenantUuid);
            await closeExpired(em);
            const grants = (await grantsOf(em, req.nomineeUserId)).map(grantFact);
            if (!isActiveStaff(grants, now)) throw notStaff();
            if (holdsDslRole(grants, now))
              throw coded.failedPrecondition(
                "iam_dsl_already_lead",
                "This person is already a safeguarding lead",
              );
            const refusal = nominationRefusal({
              nominator: a.userID,
              nominee: req.nomineeUserId,
              nominations: (await loadRows(em)).map(factOf),
              now,
            });
            if (refusal) refuse(refusal);
            let inserted: NominationRow[];
            try {
              inserted = await em.execute<NominationRow[]>(
                `INSERT INTO dsl_nominations
                   (id, tenant_id, nominee_user_id, nominated_by, status, created_at, expires_at)
                 VALUES (?, ?::uuid, ?::uuid, ?::uuid, 'pending', ?, ?)
                 RETURNING ${COLS}`,
                [
                  fromPublicId("dslNomination", newPublicId("dslNomination")),
                  tenantUuid,
                  fromPublicId("user", req.nomineeUserId),
                  fromPublicId("user", a.userID),
                  now,
                  expiresAtFrom(now),
                ],
              );
            } catch (e) {
              // Another request opened one between the check and the write (one open per academy).
              if (e instanceof UniqueConstraintViolationException) refuse("pending_exists");
              throw e;
            }
            const first = inserted[0];
            if (!first) throw new Error("dsl nomination insert returned no row");
            return { row: first, admins: await ownersAndAdmins(em) };
          });
          const f = factOf(row);
          const names = await namesOf([f.nomineeUserId, f.nominatedBy]);
          await recordAudit(a, a.tenantID, {
            action: "dsl_nomination.created",
            scopePath: root.path,
            ...nominationAudit(f, null, "pending", req.idempotencyKey),
          });
          await tellAcademy(admins, "offered", f, names.get(f.nomineeUserId) ?? FALLBACK_NAME);
          return nominationWire(row, names, now);
        },
      );
    }),
);

/**
 * Cancel an open offer: the person who asked, or any other owner or admin (`iam.grants.manage`
 * on the root). An offer already answered or run out can't be cancelled.
 */
export const cancelSafeguardingLeadNomination = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/iam/safeguarding-lead/nominations/:nominationId/cancel",
  },
  async (req: Idem & { nominationId: string }): Promise<DslNominationWire> =>
    guard(async () => {
      const a = tenantCaller();
      const id = fromPublicId("dslNomination", req.nominationId);
      // Authorise before the helper (C-37): a replay never runs the callback.
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelSafeguardingLeadNomination",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the offer's own existence.
          const now = new Date();
          const { row, admins } = await withTenant(await getOrm(), a, async (em) => {
            await closeExpired(em);
            const done = await em.execute<NominationRow[]>(
              `UPDATE dsl_nominations
                  SET status = 'cancelled', decided_at = now(), decided_by = ?::uuid
                WHERE id = ?::uuid AND status = 'pending' AND expires_at > now()
                RETURNING ${COLS}`,
              [fromPublicId("user", a.userID), id],
            );
            const first = done[0];
            if (!first) {
              const [cur] = await em.execute<NominationRow[]>(
                `SELECT ${COLS} FROM dsl_nominations WHERE id = ?::uuid`,
                [id],
              );
              if (!cur) throw nominationNotFound();
              closed(effectiveStatus(factOf(cur), now));
            }
            return { row: first, admins: await ownersAndAdmins(em) };
          });
          const f = factOf(row);
          const names = await namesOf([f.nomineeUserId, f.nominatedBy]);
          await recordAudit(a, a.tenantID, {
            action: "dsl_nomination.cancelled",
            scopePath: root.path,
            ...nominationAudit(f, "pending", "cancelled", req.idempotencyKey),
          });
          await tellAcademy(admins, "cancelled", f, names.get(f.nomineeUserId) ?? FALLBACK_NAME);
          return nominationWire(row, names, now);
        },
      );
    }),
);

/** The caller's own latest offer in the active academy (open first), or null. */
export const mySafeguardingLeadOffer = api(
  { expose: true, auth: true, method: "GET", path: "/iam/safeguarding-lead/offer" },
  async (): Promise<{ offer: DslOfferWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<NominationRow[]>(
          `SELECT ${COLS} FROM dsl_nominations WHERE nominee_user_id = ?::uuid
            ORDER BY created_at DESC, id DESC LIMIT 20`,
          [fromPublicId("user", a.userID)],
        ),
      );
      const row =
        rows.find((r) => effectiveStatus(factOf(r), now) === "pending") ?? rows[0] ?? null;
      if (!row) return { offer: null };
      const names = await namesOf([factOf(row).nominatedBy]);
      return { offer: offerWire(row, names, now) };
    }),
);

/** Load the caller's own offer for an answer; another member's offer is simply not found. */
async function ownOpenOffer(
  em: EntityManager,
  a: AuthData,
  id: string,
  now: Date,
): Promise<NominationRow> {
  const [cur] = await em.execute<NominationRow[]>(
    `SELECT ${COLS} FROM dsl_nominations WHERE id = ?::uuid FOR UPDATE`,
    [id],
  );
  if (!cur || toPublicId("user", cur.nominee_user_id) !== a.userID) throw nominationNotFound();
  const status = effectiveStatus(factOf(cur), now);
  if (status !== "pending") closed(status);
  return cur;
}

/**
 * Accept: the person asked, in their own session, with a second factor proved in the last few
 * minutes (lib/step-up.ts; a support session never has one). They must still be active staff, the
 * person who asked must still manage access, and the role must not travel back up the chain. They
 * receive the `dsl` grant on the academy root (unless they already hold it), which puts them on
 * the safeguarding lead rota.
 */
export const acceptSafeguardingLead = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/iam/safeguarding-lead/offer/:nominationId/accept",
  },
  async (req: Idem & { nominationId: string }): Promise<DslOfferWire> =>
    guard(async () => {
      const a = tenantCaller();
      const id = fromPublicId("dslNomination", req.nominationId);
      requireFreshSecondFactor(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "acceptSafeguardingLead",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The offer is the caller's own (checked inside); nobody else's.
          const { member } = await identity.memberCheck({
            userId: a.userID,
            tenantId: a.tenantID,
          });
          if (!member) throw nominationNotFound();
          const root = await tenancy.rootScope();
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const now = new Date();
          const { row, grantId, admins } = await withTenant(await getOrm(), a, async (em) => {
            await lockAcademy(em, tenantUuid);
            const cur = await ownOpenOffer(em, a, id, now);
            const f = factOf(cur);
            const own = (await grantsOf(em, a.userID)).map(grantFact);
            if (!isActiveStaff(own, now)) throw notStaff();
            if (!managesAccess(f.nominatedBy, await grantsOf(em, f.nominatedBy), root.path))
              throw coded.failedPrecondition(
                "iam_dsl_nomination_closed",
                "The person who asked can no longer name the safeguarding lead. Ask an owner or admin for a new request.",
              );
            const others = (await loadRows(em)).map(factOf).filter((n) => n.id !== f.id);
            if (isRoundTrip({ giver: f.nominatedBy, subject: a.userID, nominations: others, now }))
              refuse("round_trip");
            let given: string | null = null;
            if (!holdsDslRole(own, now)) {
              await assertStaffLoginRoom(em, DSL_ROLE, a.userID);
              given = newPublicId("grant");
              await em.execute(
                `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role,
                                     permission, conditions, starts_at, expires_at, note,
                                     created_by, created_at, updated_at, revoked_at, revoked_by)
                 VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, ?, NULL, '{}', NULL, NULL, ?,
                         ?::uuid, ?, ?, NULL, NULL)`,
                [
                  fromPublicId("grant", given),
                  tenantUuid,
                  fromPublicId("scope", root.id),
                  root.path,
                  fromPublicId("user", a.userID),
                  DSL_ROLE,
                  `Safeguarding lead: accepted the request ${f.id}`,
                  fromPublicId("user", f.nominatedBy),
                  now,
                  now,
                ],
              );
              await bumpVersion(em, tenantUuid, fromPublicId("user", a.userID));
            }
            const [done] = await em.execute<NominationRow[]>(
              `UPDATE dsl_nominations
                  SET status = 'accepted', decided_at = ?, decided_by = ?::uuid, grant_id = ?::uuid
                WHERE id = ?::uuid AND status = 'pending'
                RETURNING ${COLS}`,
              [
                now,
                fromPublicId("user", a.userID),
                given ? fromPublicId("grant", given) : null,
                id,
              ],
            );
            if (!done) closed("accepted");
            return { row: done, grantId: given, admins: await ownersAndAdmins(em) };
          });
          const f = factOf(row);
          const names = await namesOf([f.nomineeUserId, f.nominatedBy]);
          await recordAudit(a, a.tenantID, {
            action: "dsl_nomination.accepted",
            scopePath: root.path,
            ...nominationAudit(f, "pending", "accepted", req.idempotencyKey),
          });
          if (grantId) {
            await recordAudit(a, a.tenantID, {
              action: "grant.given",
              scopePath: root.path,
              target: { type: "grant", id: grantId, label: DSL_ROLE },
              changes: [
                { field: "subjectUserId", after: a.userID, class: "internal" },
                { field: "role", after: DSL_ROLE, class: "public" },
                { field: "scopePath", after: root.path, class: "public" },
              ],
              reason: `Accepted the safeguarding lead request ${f.id}`,
              idempotencyKey: req.idempotencyKey,
            });
            await publishGrant(a.tenantID, "given", {
              id: grantId,
              subjectUserId: a.userID,
              role: DSL_ROLE,
              scopePath: root.path,
            });
          }
          await tellAcademy(admins, "accepted", f, names.get(f.nomineeUserId) ?? FALLBACK_NAME);
          return offerWire(row, names, now);
        },
      );
    }),
);

/** Decline: the person asked. Nothing is given; owners and admins are told so they can ask again. */
export const declineSafeguardingLead = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/iam/safeguarding-lead/offer/:nominationId/decline",
  },
  async (req: Idem & { nominationId: string }): Promise<DslOfferWire> =>
    guard(async () => {
      const a = tenantCaller();
      const id = fromPublicId("dslNomination", req.nominationId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "declineSafeguardingLead",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The offer is the caller's own (checked inside); nobody else's.
          const root = await tenancy.rootScope();
          const now = new Date();
          const { row, admins } = await withTenant(await getOrm(), a, async (em) => {
            await ownOpenOffer(em, a, id, now);
            const [done] = await em.execute<NominationRow[]>(
              `UPDATE dsl_nominations
                  SET status = 'declined', decided_at = ?, decided_by = ?::uuid
                WHERE id = ?::uuid AND status = 'pending'
                RETURNING ${COLS}`,
              [now, fromPublicId("user", a.userID), id],
            );
            if (!done) closed("declined");
            return { row: done, admins: await ownersAndAdmins(em) };
          });
          const f = factOf(row);
          const names = await namesOf([f.nomineeUserId, f.nominatedBy]);
          await recordAudit(a, a.tenantID, {
            action: "dsl_nomination.declined",
            scopePath: root.path,
            ...nominationAudit(f, "pending", "declined", req.idempotencyKey),
          });
          await tellAcademy(admins, "declined", f, names.get(f.nomineeUserId) ?? FALLBACK_NAME);
          return offerWire(row, names, now);
        },
      );
    }),
);
