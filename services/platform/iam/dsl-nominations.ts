/**
 * @file dsl-nominations.ts
 * @description Naming the safeguarding lead (ACA-2881, CTO ruling 30 Nov; hardened by ACA-2885). The
 * restricted `dsl` role can't be given through `createGrant` by anyone who doesn't hold it, so an
 * academy that has no lead had no way to name one and could not go live. These endpoints are that
 * way, and the only one:
 *
 *   GET  /iam/safeguarding-lead                                   owners / admins: the open offer,
 *                                                                  whether they may ask, who, and
 *                                                                  the 90-day confirmations waiting
 *   POST /iam/safeguarding-lead/nominations                       ask ANOTHER active staff member
 *   PUT  /iam/safeguarding-lead/nominations/:id/cancel            the person who asked, or any
 *                                                                  other owner or admin
 *   GET  /iam/safeguarding-lead/offer                             the person asked: their offer
 *   POST /iam/safeguarding-lead/offer/:id/accept                  the person asked, own session,
 *                                                                  fresh second factor
 *   POST /iam/safeguarding-lead/offer/:id/decline                 the person asked
 *
 * Asking needs `iam.grants.manage` on the academy root, in the member's own session. A support
 * session is refused on every write here with `iam_dsl_support_session` (ACA-2885), not only hidden
 * by the console. The rules (self, round trip through offers and direct `dsl` grants, one open
 * offer at a time, the 90-day confirmation) are dsl-nominations-rules.ts. Nothing changes until the
 * person asked accepts: then, and only then, they receive the `dsl` grant on the root
 * (`grant.given`, `iam.grant-changed`), which puts them on safety's lead rota, and the go-live
 * `safeguarding_lead` requirement reads that rota. If they asked or cancelled a request in the last
 * 90 days, another academy-wide owner confirms first (dsl-confirmations.ts). The person who asked
 * never gains a safeguarding permission. An offer ends after 7 days; the hourly sweep closes it and
 * tells the person who asked (dsl-nomination-sweep.ts).
 *
 * Candidates are the academy's ACTIVE members (identity's membership, `activeMembers`) holding a
 * staff role in force: a removed member whose grant is still in force is never offered. Notices go
 * to owners and admins on the academy root only, never a branch admin (ACA-2885).
 *
 * Every write takes an idempotency key, is audited with ids and the outcome only (never a case or
 * a child), and tells the academy-wide owners and admins in-app
 * (`account.safeguarding_lead_nomination`), plus the person asked when it is offered or cancelled.
 * Tenant and member come from AuthData; the tables are RLS ENABLE + FORCE (migrations 9, 10). Raw
 * SQL on uuids, like staff invites; the shared queries are dsl-store.ts.
 *
 * Purpose: the dedicated endpoints that name the safeguarding lead (ask, cancel, answer).
 * Boundary: never through createGrant; never a self path; the asker never gains a safeguarding
 * permission; tenant and member only from AuthData; ids and outcomes only in audit and notices.
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov, option c), ACA-2885;
 * services/platform/iam/AGENTS.md.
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
  confirmationUserIds,
  confirmationWire,
  guardDslGrant,
  namesOf,
  openConfirmations,
  refuseForConfirmation,
  refuseSupportSession,
  spendConfirmation,
  type DslConfirmationWire,
  type GuardResult,
} from "./dsl-confirmations";
import {
  DSL_ROLE,
  effectiveStatus,
  eligibleCandidates,
  expiresAtFrom,
  holdsDslRole,
  isActiveStaff,
  isRoundTrip,
  nominationRefusal,
  recentlyNominatedOrCancelled,
  type GrantFact,
  type NominationRefusal,
  type NominationStatus,
} from "./dsl-nominations-rules";
import {
  academyNoticeRecipients,
  closeExpired,
  COLS,
  dslGrantEdges,
  factOf,
  grantFact,
  grantsOf,
  iso,
  loadRows,
  lockAcademy,
  roleGrants,
  type GrantSqlRow,
  type NominationRow,
} from "./dsl-store";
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
  /**
   * They asked someone to be the lead or cancelled a request in the last 90 days: if they accept,
   * another academy-wide owner confirms first (ACA-2885).
   */
  needsConfirmation: boolean;
}

/** `GET /iam/safeguarding-lead`: what the requirements centre's drawer shows. */
export interface SafeguardingLeadWire {
  /** The caller may ask someone (an owner or admin in their own session). */
  canNominate: boolean;
  /** The academy's open offer, if any (one at a time). */
  open: DslNominationWire | null;
  /** Who may be asked now; empty unless `canNominate`. */
  candidates: DslCandidateWire[];
  /** `dsl` grants waiting for, or holding, another owner's confirmation (the 90-day rule). */
  confirmations: DslConfirmationWire[];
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

function nominationWire(
  r: NominationRow,
  names: ReadonlyMap<string, string>,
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

function offerWire(r: NominationRow, names: ReadonlyMap<string, string>, now: Date): DslOfferWire {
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

/**
 * Tell the academy-wide owners and admins (and the person asked, for an offer or a cancel). Best
 * effort. `admins` comes from `academyNoticeRecipients`: never a branch-level admin.
 */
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
 * The drawer's answer: the academy's open offer, whether the caller may ask, who may be asked now
 * (active members of the academy holding a staff role in force, who are not the caller, not
 * already a lead, and not upstream of the caller), and the `dsl` grants waiting for another
 * owner's confirmation. Owners and admins (`iam.grants.view` on the root).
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
      const { rows, staff, dslGrants, confirmations } = await withTenant(
        await getOrm(),
        a,
        async (em) => ({
          rows: await loadRows(em),
          staff: canNominate ? await roleGrants(em) : [],
          dslGrants: await dslGrantEdges(em),
          confirmations: await openConfirmations(em, a, root.path, now),
        }),
      );
      const facts = rows.map(factOf);
      const open = rows.find((r) => effectiveStatus(factOf(r), now) === "pending") ?? null;
      const grantsByUser = new Map<string, GrantFact[]>();
      for (const g of staff) {
        const id = toPublicId("user", g.subject_user_id);
        const list = grantsByUser.get(id) ?? [];
        list.push(grantFact(g));
        grantsByUser.set(id, list);
      }
      // The membership is identity's: a removed member whose grant is still in force is not one.
      const staffIds = [...grantsByUser.keys()].slice(0, CANDIDATES_MAX);
      const { members } =
        staffIds.length > 0 ? await identity.activeMembers({ userIds: staffIds }) : { members: [] };
      const memberNames = new Map(members.map((m) => [m.userId, m.name]));
      const eligible = eligibleCandidates({
        caller: a.userID,
        grantsByUser,
        activeMembers: new Set(memberNames.keys()),
        nominations: facts,
        dslGrants,
        now,
      });
      const names = await namesOf([
        ...(open ? [factOf(open).nomineeUserId, factOf(open).nominatedBy] : []),
        ...confirmations.rows.flatMap(confirmationUserIds),
      ]);
      return {
        canNominate,
        open: open ? nominationWire(open, names, now) : null,
        candidates: eligible
          .map((userId) => ({
            userId,
            name: memberNames.get(userId) ?? FALLBACK_NAME,
            needsConfirmation: recentlyNominatedOrCancelled(userId, facts, now),
          }))
          .sort((x, y) => x.name.localeCompare(y.name)),
        confirmations: confirmations.rows.map((r) =>
          confirmationWire(r, names, confirmations.canConfirm.get(r.id) ?? false),
        ),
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
      refuseSupportSession(a);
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
              dslGrants: await dslGrantEdges(em),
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
            return { row: first, admins: await academyNoticeRecipients(em, root.path, now) };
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
 * on the root), in their own session. An offer already answered or run out can't be cancelled.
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
      refuseSupportSession(a);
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
            return { row: first, admins: await academyNoticeRecipients(em, root.path, now) };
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

/** What the acceptance's transaction ends with: the grant given, or a refusal to commit first. */
type AcceptOutcome =
  | { kind: "refused"; guard: Extract<GuardResult, { kind: "refused" }>; nominatedBy: string }
  | { kind: "done"; row: NominationRow; grantId: string | null; admins: string[] };

/**
 * Accept: the person asked, in their own session (a support session is refused with
 * `iam_dsl_support_session`), with a second factor proved in the last few minutes
 * (lib/step-up.ts). They must still be active staff, the person who asked must still manage access,
 * and the role must not travel back up the chain (offers and direct `dsl` grants). If they asked
 * someone or cancelled a request in the last 90 days, another academy-wide owner must have
 * confirmed it (`iam_dsl_confirm_required` until then; dsl-confirmations.ts). They receive the
 * `dsl` grant on the academy root (unless they already hold it), which puts them on the
 * safeguarding lead rota.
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
      refuseSupportSession(a);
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
          const out = await withTenant(await getOrm(), a, async (em): Promise<AcceptOutcome> => {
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
            const dslGrants = await dslGrantEdges(em);
            if (
              isRoundTrip({
                giver: f.nominatedBy,
                subject: a.userID,
                nominations: others,
                dslGrants,
                now,
              })
            )
              refuse("round_trip");
            let given: string | null = null;
            if (!holdsDslRole(own, now)) {
              // ACA-2885: asked or cancelled in the last 90 days: another owner confirms first. A
              // refusal stores (or reuses) the request and commits it; the caller then refuses.
              const check = await guardDslGrant(em, {
                tenantUuid,
                subject: a.userID,
                grantor: f.nominatedBy,
                requestedBy: a.userID,
                nominator: f.nominatedBy,
                via: "nomination",
                nominationId: f.id,
                rootPath: root.path,
                now,
              });
              if (check.kind === "refused")
                return { kind: "refused", guard: check, nominatedBy: f.nominatedBy };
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
              if (check.kind === "confirmed")
                await spendConfirmation(em, check.confirmationId, given);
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
            return {
              kind: "done",
              row: done,
              grantId: given,
              admins: await academyNoticeRecipients(em, root.path, now),
            };
          });
          if (out.kind === "refused")
            return refuseForConfirmation(
              a,
              out.guard,
              {
                subject: a.userID,
                grantor: out.nominatedBy,
                via: "nomination",
                rootPath: root.path,
              },
              req.idempotencyKey,
            );
          const { row, grantId, admins } = out;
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

/**
 * Decline: the person asked, in their own session (never a support session). Nothing is given;
 * the academy-wide owners and admins are told so they can ask again.
 */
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
      refuseSupportSession(a);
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
            return { row: done, admins: await academyNoticeRecipients(em, root.path, now) };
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
