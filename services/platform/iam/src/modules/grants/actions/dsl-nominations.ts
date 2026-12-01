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
 * ACA-2886 (the drawer's section C items): a request is for the LEAD or the DEPUTY (`position`;
 * both accept the same way and receive the same `dsl` grant, the deputy covering when the lead is
 * away). Only staff with in-date safeguarding training (care/safety's credentials, through
 * `safety.safeguardingTraining`) are offered, asked or accepted; the drawer is told who else was
 * left out and why. "Change" on a finished row is a new request for a held position: the current
 * holder stays until the new person accepts, and that acceptance takes back the grant the holder's
 * own request gave (`grant.revoked`, `iam.grant-changed`) and tells them (`replaced`).
 *
 * ACA-2910: who holds a position, who is "already a lead" and whether an acceptance gives a grant
 * are read from academy-wide, unconditioned `dsl` grants in force only (`holdsDslRole`,
 * `dslHolders`); a conditioned or branch `dsl` grant never counts as the lead.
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
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov, option c), ACA-2885, ACA-2886,
 * ACA-2910; services/platform/iam/AGENTS.md.
 */
import {
  safeguardingLeadNominationIntents,
  safeguardingLeadReplacedIntents,
  type SafeguardingLeadChange,
} from "@academorix/domain";
import { resolvePermissions } from "@academorix/iam";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { UniqueConstraintViolationException, type EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { identity, notifications, safety, tenancy } from "~encore/clients";

import type { AuditInput } from "../../../../../service-kit/audit";
import type { AuthData, GrantData } from "../../../../../service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { toIamGrants } from "../../../../../service-kit/grants";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { sendIntents } from "../../../../../service-kit/notify-intents";
import { requireFreshSecondFactor } from "../../../../../service-kit/step-up";
import { recordAudit } from "../../../../../../academorix/scheduling/src/modules/scheduling/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { isCustomRole } from "../../custom_roles/functions/custom-roles-core.function";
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
  currentHolder,
  DSL_ROLE,
  effectiveStatus,
  eligibleCandidates,
  expiresAtFrom,
  holdsDslRole,
  isActiveStaff,
  isRoundTrip,
  nominationRefusal,
  recentlyNominatedOrCancelled,
  replacedGrant,
  splitByTraining,
  trainingExclusion,
  type DslPosition,
  type GrantFact,
  type NominationFact,
  type NominationRefusal,
  type NominationStatus,
  type TrainingExclusion,
  type TrainingFact,
} from "./dsl-nominations-rules";
import {
  academyNoticeRecipients,
  closeExpired,
  COLS,
  dslGrantEdges,
  dslHolders,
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
import { publishGrantChangesSoon, stageGrantChange } from "./grant-outbox";
import { assertStaffLoginRoom } from "./founder.action";
import { bumpVersion } from "../services/grants.service";
import { getOrm } from "../../../database/orm";
import { ownerRankOn } from "./owner-rank-flag";

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** One offer, as owners and admins see it. Names come from identity per request, never stored. */
export interface DslNominationWire {
  /** `dsn_…` */
  id: string;
  nomineeUserId: string;
  nomineeName: string;
  nominatedByUserId: string;
  nominatedByName: string;
  /** lead | deputy (ACA-2886). */
  position: DslPosition;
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
  /** The end date (`YYYY-MM-DD`) of their in-date safeguarding training (ACA-2886). */
  trainingValidTo: string;
}

/** Someone who could otherwise be asked, left out by the training filter, and why (ACA-2886). */
export interface DslExcludedWire {
  userId: string;
  name: string;
  /** training_missing | training_expired | training_unverified */
  reason: TrainingExclusion;
}

/** Who holds a position now, and since when (ACA-2886). */
export interface DslHolderWire {
  userId: string;
  name: string;
  /** When they accepted. */
  since: string;
}

/** `GET /iam/safeguarding-lead`: what the requirements centre's drawer shows. */
export interface SafeguardingLeadWire {
  /** The caller may ask someone (an owner or admin in their own session). */
  canNominate: boolean;
  /** The academy's open request for the LEAD, if any (one per position). */
  open: DslNominationWire | null;
  /** The academy's open request for the DEPUTY, if any (ACA-2886). */
  openDeputy: DslNominationWire | null;
  /** Who holds each position now (ACA-2886); a lead named outside this flow reads as null. */
  current: { lead: DslHolderWire | null; deputy: DslHolderWire | null };
  /** How many people hold the `dsl` role now, however it was given (the drawer's Name or Change). */
  holderCount: number;
  /**
   * Who may be asked now, each with in-date safeguarding training (ACA-2886); the same people may
   * be asked for the lead or the deputy. Empty unless `canNominate`.
   */
  candidates: DslCandidateWire[];
  /** Who would otherwise be offered but has no in-date training, and why; empty unless `canNominate`. */
  excluded: DslExcludedWire[];
  /** `dsl` grants waiting for, or holding, another owner's confirmation (the 90-day rule). */
  confirmations: DslConfirmationWire[];
}

/** One offer, as the person asked sees it. */
export interface DslOfferWire {
  id: string;
  nominatedByName: string;
  /** lead | deputy (ACA-2886). */
  position: DslPosition;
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
    position: f.position,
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
    position: w.position,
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

/** Safeguarding training of each user, from care/safety (status word and end date only). */
async function trainingOf(userIds: readonly string[]): Promise<Map<string, TrainingFact>> {
  if (userIds.length === 0) return new Map();
  const { staff } = await safety.safeguardingTraining({ userIds: [...userIds] });
  return new Map(staff.map((t) => [t.userId, { status: t.status, expiresOn: t.expiresOn }]));
}

/**
 * Refuse anyone whose safeguarding training is not in date (ACA-2886): checked when they are asked
 * and again when they accept, since a record can run out or be removed in between.
 */
async function requireTraining(userId: string): Promise<void> {
  const t = (await trainingOf([userId])).get(userId);
  if (!t || trainingExclusion(t.status) !== null)
    throw coded.failedPrecondition(
      "iam_dsl_training_required",
      "Safeguarding training must be recorded, verified and in date before someone can be the safeguarding lead or deputy",
    );
}

/** Who holds `position` now, as the drawer shows it (null when nobody accepted through this flow). */
function holderWire(
  n: NominationFact | null,
  names: ReadonlyMap<string, string>,
): DslHolderWire | null {
  if (!n?.decidedAt) return null;
  return {
    userId: n.nomineeUserId,
    name: names.get(n.nomineeUserId) ?? FALLBACK_NAME,
    since: n.decidedAt.toISOString(),
  };
}

const alreadyLead = () =>
  coded.failedPrecondition("iam_dsl_already_lead", "This person is already a safeguarding lead");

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
  row: { id: string; nomineeUserId: string; position: DslPosition },
  nomineeName: string,
): Promise<void> {
  await sendIntents(
    (r, o) => notifications.emitIntents(r, o),
    safeguardingLeadNominationIntents({
      nominationId: row.id,
      change,
      position: row.position,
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
      { field: "position", after: f.position, class: "public" },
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
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/iam/safeguarding-lead" },
  async (): Promise<SafeguardingLeadWire> =>
    guard(async () => {
      const a = tenantCaller();
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.view", root.path);
      const canNominate = mayNominate(a, root.path);
      const now = new Date();
      // ACA-2894: whether an owner made lately by someone in a grant may confirm it (the flag).
      const selfMadeRule = await ownerRankOn();
      const { rows, staff, dslGrants, confirmations, holders } = await withTenant(
        await getOrm(),
        a,
        async (em) => ({
          rows: await loadRows(em),
          staff: canNominate ? await roleGrants(em) : [],
          dslGrants: await dslGrantEdges(em),
          confirmations: await openConfirmations(em, a, root.path, now, selfMadeRule),
          holders: await dslHolders(em, root.path, now),
        }),
      );
      const facts = rows.map(factOf);
      const openOf = (position: DslPosition) =>
        rows.find((r) => {
          const f = factOf(r);
          return f.position === position && effectiveStatus(f, now) === "pending";
        }) ?? null;
      const open = openOf("lead");
      const openDeputy = openOf("deputy");
      const lead = currentHolder("lead", facts, (u) => holders.has(u));
      const deputy = currentHolder("deputy", facts, (u) => holders.has(u));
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
        rootPath: root.path,
        now,
      });
      // ACA-2886: only in-date safeguarding training is offered; the rest are shown with why.
      const { offered, excluded } = splitByTraining(eligible, await trainingOf(eligible));
      const names = await namesOf([
        ...[open, openDeputy].flatMap((r) =>
          r ? [factOf(r).nomineeUserId, factOf(r).nominatedBy] : [],
        ),
        ...[lead, deputy].flatMap((n) => (n ? [n.nomineeUserId] : [])),
        ...confirmations.rows.flatMap(confirmationUserIds),
      ]);
      const nameOf = (userId: string) => memberNames.get(userId) ?? FALLBACK_NAME;
      return {
        canNominate,
        open: open ? nominationWire(open, names, now) : null,
        openDeputy: openDeputy ? nominationWire(openDeputy, names, now) : null,
        current: { lead: holderWire(lead, names), deputy: holderWire(deputy, names) },
        holderCount: holders.size,
        candidates: offered
          .map(({ userId, validTo }) => ({
            userId,
            name: nameOf(userId),
            needsConfirmation: recentlyNominatedOrCancelled(userId, facts, now),
            trainingValidTo: validTo,
          }))
          .sort((x, y) => x.name.localeCompare(y.name)),
        excluded: excluded
          .map(({ userId, reason }) => ({ userId, name: nameOf(userId), reason }))
          .sort((x, y) => x.name.localeCompare(y.name)),
        confirmations: confirmations.rows.map((r) =>
          confirmationWire(
            r,
            names,
            confirmations.canConfirm.get(r.id) ?? false,
            confirmations.ops,
          ),
        ),
      };
    }),
);

/**
 * Ask another active staff member to be the safeguarding lead, or (`position: "deputy"`,
 * ACA-2886) the deputy. Nothing is given until they accept; asking for a position someone holds
 * ("Change") replaces them only then. Refused: the caller themself, a round trip, an open offer
 * already waiting for that position or that person, someone who is not active staff, someone who
 * is already a lead, someone without in-date safeguarding training, and any support session.
 */
export const nominateSafeguardingLead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/iam/safeguarding-lead/nominations",
  },
  async (
    req: Idem & { nomineeUserId: string; position?: DslPosition },
  ): Promise<DslNominationWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.nomineeUserId);
      const position: DslPosition = req.position ?? "lead";
      if (position !== "lead" && position !== "deputy")
        throw coded.invalidArgument("invalid_input", "position is lead or deputy");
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
          // Staff and already-a-lead answer first (checked again under the lock below); then the
          // training (ACA-2886), read from safety outside the academy's transaction.
          const before = (
            await withTenant(await getOrm(), a, (em) => grantsOf(em, req.nomineeUserId))
          ).map(grantFact);
          if (!isActiveStaff(before, now)) throw notStaff();
          if (holdsDslRole(before, root.path, now)) throw alreadyLead();
          await requireTraining(req.nomineeUserId);
          const { row, admins } = await withTenant(await getOrm(), a, async (em) => {
            await lockAcademy(em, tenantUuid);
            await closeExpired(em);
            const grants = (await grantsOf(em, req.nomineeUserId)).map(grantFact);
            if (!isActiveStaff(grants, now)) throw notStaff();
            if (holdsDslRole(grants, root.path, now)) throw alreadyLead();
            const refusal = nominationRefusal({
              nominator: a.userID,
              nominee: req.nomineeUserId,
              position,
              nominations: (await loadRows(em)).map(factOf),
              dslGrants: await dslGrantEdges(em),
              now,
            });
            if (refusal) refuse(refusal);
            let inserted: NominationRow[];
            try {
              inserted = await em.execute<NominationRow[]>(
                `INSERT INTO dsl_nominations
                   (id, tenant_id, nominee_user_id, nominated_by, status, created_at, expires_at,
                    position)
                 VALUES (?, ?::uuid, ?::uuid, ?::uuid, 'pending', ?, ?, ?)
                 RETURNING ${COLS}`,
                [
                  fromPublicId("dslNomination", newPublicId("dslNomination")),
                  tenantUuid,
                  fromPublicId("user", req.nomineeUserId),
                  fromPublicId("user", a.userID),
                  now,
                  expiresAtFrom(now),
                  position,
                ],
              );
            } catch (e) {
              // Another request opened one between the check and the write (one open per position
              // and per person).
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
    sensitive: true,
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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/iam/safeguarding-lead/offer",
  },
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
  | {
      kind: "done";
      row: NominationRow;
      grantId: string | null;
      admins: string[];
      /** The holder's grant this acceptance took back (Change, ACA-2886), or null. */
      replaced: { grantId: string; userId: string; scopePath: string } | null;
    };

/** One grant taken back by a replacement (ids as text). */
interface RevokedSqlRow {
  id: string;
  subject_user_id: string;
  scope_path: string;
}

/**
 * Accept: the person asked, in their own session (a support session is refused with
 * `iam_dsl_support_session`), with a second factor proved in the last few minutes
 * (lib/step-up.ts). They must still be active staff, the person who asked must still manage access,
 * and the role must not travel back up the chain (offers and direct `dsl` grants). If they asked
 * someone or cancelled a request in the last 90 days, another academy-wide owner must have
 * confirmed it (`iam_dsl_confirm_required` until then; dsl-confirmations.ts). Their safeguarding
 * training must still be in date (ACA-2886). They receive the `dsl` grant on the academy root
 * (unless they already hold it), which puts them on the safeguarding lead rota; if someone else
 * held the position, the grant that person's own accepted request gave is taken back in the same
 * transaction (Change, ACA-2886) and they are told.
 */
export const acceptSafeguardingLead = api(
  {
    expose: true,
    sensitive: true,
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
          await requireTraining(a.userID);
          const root = await tenancy.rootScope();
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const now = new Date();
          // ACA-2894: read once, before the transaction (the self-made owner rule's flag).
          const selfMadeRule = await ownerRankOn();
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
            // Change (ACA-2886): who holds this position until now; read before anything is given.
            const holders = await dslHolders(em, root.path, now);
            const holder = currentHolder(f.position, others, (u) => holders.has(u));
            const replacing = replacedGrant(holder, a.userID);
            let given: string | null = null;
            // ACA-2910: only an academy-wide, unconditioned dsl grant already makes them a lead; a
            // conditioned or branch one does not, so the acceptance gives the full grant.
            if (!holdsDslRole(own, root.path, now)) {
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
                selfMadeRule,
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
                  f.position === "deputy"
                    ? `Deputy safeguarding lead: accepted the request ${f.id}`
                    : `Safeguarding lead: accepted the request ${f.id}`,
                  fromPublicId("user", f.nominatedBy),
                  now,
                  now,
                ],
              );
              await bumpVersion(em, tenantUuid, fromPublicId("user", a.userID));
              if (check.kind === "confirmed")
                await spendConfirmation(em, check.confirmationId, given);
            }
            // The holder stays until now; their own request's grant is taken back with this one.
            // `revoked_by` is the person who asked for the change, as the new grant's giver.
            let replaced: { grantId: string; userId: string; scopePath: string } | null = null;
            if (replacing) {
              const [gone] = await em.execute<RevokedSqlRow[]>(
                `UPDATE grants SET revoked_at = ?, revoked_by = ?::uuid, updated_at = ?
                  WHERE id = ?::uuid AND revoked_at IS NULL
                  RETURNING id::text AS id, subject_user_id::text AS subject_user_id,
                            scope_path::text AS scope_path`,
                [now, fromPublicId("user", f.nominatedBy), now, fromPublicId("grant", replacing)],
              );
              if (gone) {
                await bumpVersion(em, tenantUuid, gone.subject_user_id);
                replaced = {
                  grantId: toPublicId("grant", gone.id),
                  userId: toPublicId("user", gone.subject_user_id),
                  scopePath: gone.scope_path,
                };
              }
            }
            const [done] = await em.execute<NominationRow[]>(
              `UPDATE dsl_nominations
                  SET status = 'accepted', decided_at = ?, decided_by = ?::uuid, grant_id = ?::uuid,
                      replaced_grant_id = ?::uuid
                WHERE id = ?::uuid AND status = 'pending'
                RETURNING ${COLS}`,
              [
                now,
                fromPublicId("user", a.userID),
                given ? fromPublicId("grant", given) : null,
                replaced ? fromPublicId("grant", replaced.grantId) : null,
                id,
              ],
            );
            if (!done) closed("accepted");
            // ACA-2929: safety's rota (and every other grant-changed subscriber) learns both changes
            // from events that commit with them (iam's outbox), published right after the commit.
            if (given)
              await stageGrantChange(em, a.tenantID, "given", {
                id: given,
                subjectUserId: a.userID,
                role: DSL_ROLE,
                scopePath: root.path,
              });
            if (replaced)
              await stageGrantChange(em, a.tenantID, "revoked", {
                id: replaced.grantId,
                subjectUserId: replaced.userId,
                role: DSL_ROLE,
                scopePath: replaced.scopePath,
              });
            return {
              kind: "done",
              row: done,
              grantId: given,
              admins: await academyNoticeRecipients(em, root.path, now),
              replaced,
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
          const { row, grantId, admins, replaced } = out;
          if (grantId || replaced) await publishGrantChangesSoon(a.tenantID);
          const f = factOf(row);
          const names = await namesOf([
            f.nomineeUserId,
            f.nominatedBy,
            ...(replaced ? [replaced.userId] : []),
          ]);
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
          }
          if (replaced) {
            // Ids, the role and the reason only: never a case or a child.
            await recordAudit(a, a.tenantID, {
              action: "grant.revoked",
              scopePath: replaced.scopePath,
              target: { type: "grant", id: replaced.grantId, label: DSL_ROLE },
              changes: [
                { field: "subjectUserId", after: replaced.userId, class: "internal" },
                { field: "replacedBy", after: a.userID, class: "internal" },
              ],
              reason: `Replaced as ${f.position === "deputy" ? "deputy safeguarding lead" : "safeguarding lead"} by the request ${f.id}`,
              dedupeKey: `grant.revoked:${replaced.grantId}`,
            });
            await sendIntents(
              (r, o) => notifications.emitIntents(r, o),
              safeguardingLeadReplacedIntents({
                nominationId: f.id,
                position: f.position,
                replacedUserId: replaced.userId,
                newHolderName: names.get(f.nomineeUserId) ?? FALLBACK_NAME,
                at: now.toISOString(),
              }),
              "iam",
            );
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
    sensitive: true,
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
