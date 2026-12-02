import {
  APPROVAL_KINDS,
  APPROVAL_KIND_ORDER,
  DOCUMENT_TYPES,
  checkApprovalDecision,
  checkScheduleConflictDraft,
  clashBranchPath,
  countApprovals,
  formatMoney,
  formatRange,
  isApprovalOverdue,
  isWithin,
  parseApprovalId,
  reachesBranch,
  scheduleConflictView,
  sortApprovals,
  staffIntents,
  type ApprovalKind,
  type NotificationIntent,
  type DocumentType,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { AcademorixPermission } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { commerce, iam, notifications, people, scheduling, tenancy } from "~encore/clients";

import {
  extraSessionChanged,
  invoiceChanged,
  refundChanged,
  type ExtraSessionChangedV1,
  type RefundChangedV1,
  type InvoiceChangedV1,
} from "../../../../../../pay/commerce/src/infra/topics";
import type { AuthData } from "#lib/auth-data";
import { can, holdsAsStaff, tenantCaller } from "#lib/authz";
import { allowedOn, requireOn, type CheckedObject } from "#lib/relations";
import type { ActionContext } from "#lib/kit/action";
import { announce, recordChange } from "#lib/realtime/changes";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  documentChanged,
  transferChanged,
  type TransferChangedV1,
  type DocumentChangedV1,
} from "../../../../../../academorix/people/src/infra/topics";
import {
  approverIntents,
  approversScope,
  requesterIntents,
  type DecidedApproval,
} from "../functions/approval-notices.function";
import { recordAudit } from "../../front_desk/functions/audit-publish.function";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { idempotencyStore } from "../../../infra/cache";
import { ApprovalRow, InvoiceRefRow, type Approval } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type {
  ApprovalInboxWire,
  ApprovalWire,
  DecideApprovalResultWire,
} from "../../front_desk/functions/wire.function";
import { gate } from "../../front_desk/functions/gate.function";
import { callerName } from "../../front_desk/functions/caller-name";

/*
 * The approvals inbox (M9): ONE list of pending decisions across modules. A read model —
 * refunds (commerce `refund-changed`), transfers (people `transfer-changed`) and documents
 * (people `document-changed`) arrive as events; playing-up, discount and leave requests are
 * raised here. A decision calls the owning service (people, commerce's wallet credit,
 * scheduling's staff busy blocks), which runs its own checks; one failure never blocks the others.
 */

const DAY = 86_400_000;

/** Who decides each kind — the owning module's permission. */
const DECIDE: Record<ApprovalKind, AcademorixPermission> = {
  refund: "invoices.refund",
  transfer: "transfers.approve",
  playing_up: "athletes.override_age",
  discount: "discounts.manage",
  document: "documents.manage",
  leave: "leave.approve",
  // Or a head coach of the other session's branch (`decidesClash`); scheduling checks again.
  schedule_conflict: "events.manage",
  // Spec 058 E.28: commerce checks extras.decide again on its own decide endpoint.
  extra_session: "extras.decide",
};
const DECIDER_COPY: Record<ApprovalKind, string> = {
  refund: "Finance, owners and admins approve refunds",
  transfer: "Owners, admins and branch managers approve transfers",
  playing_up: "Only owners and admins can let an athlete play up",
  discount: "Finance, owners and admins decide discounts",
  document: "Your role can't verify documents",
  leave: "Owners, admins and branch managers approve leave",
  schedule_conflict: "The other session's branch decides this clash",
  extra_session: "Finance, owners, admins and branch managers decide extra sessions",
};

/** Whether the caller may see a kind at all (read permission in the owning module). */
function seesKind(a: AuthData, kind: ApprovalKind): boolean {
  switch (kind) {
    case "refund":
      return can(a, "refunds.request", null);
    case "transfer":
    case "document":
      return can(a, "athletes.view", null);
    case "playing_up":
      return true;
    case "discount":
      return can(a, "orders.manage", null) || can(a, "discounts.manage", null);
    case "leave":
      return can(a, "leave.approve", null) || can(a, "reception.use", null);
    case "schedule_conflict":
      // Row-level: only staff reaching one of the two branches (`rowVisible`).
      return true;
    case "extra_session":
      return can(a, "entitlements.view", null);
  }
}

const inGrants = (a: AuthData, path: string | null | undefined) =>
  !path || a.grantedPaths.some((g) => isWithin(path, g));

const HEAD_COACH = "head_coach";

/**
 * The inbox is `approvals.view`; staff who cancel their own teams' sessions (head coaches, who lack
 * it: `events.cancel` on their teams) get the coach clashes addressed to their branch only
 * (blueprint D3), and decide those on their own teams' sessions (`decidesClash`).
 */
const hasInbox = (a: AuthData) => can(a, "approvals.view", null);
function requireInbox(a: AuthData) {
  if (!hasInbox(a) && !holdsAsStaff(a, "events.cancel"))
    throw coded.permissionDenied(
      "front_desk_missing_permission_approvals_view",
      "missing permission approvals.view",
    );
}

/*
 * F-03: a refund is listed and decided at its own scope (its invoice's, else its order's, carried
 * by `refund-changed`), never "held anywhere": a finance user of one branch does not see another
 * branch's refunds. A refund row stored before the event carried a scope counts as academy-wide
 * (the root), so only staff with a refund permission across the academy see it until its next event
 * fills the scope in.
 */

/** The academy root's path, asked only when a refund row has no scope; unknown = such rows stay hidden. */
async function rootForRefunds(rows: readonly Approval[]): Promise<string | null> {
  if (!rows.some((r) => r.kind === "refund" && !r.scopePath)) return null;
  try {
    return (await tenancy.rootScope()).path;
  } catch {
    return null;
  }
}

/** The scope a refund row is checked at (null = unknown: nobody). */
const refundPath = (r: Approval, root: string | null): string | null => r.scopePath ?? root;

/** The caller's refund reach at `path`: `refunds.request` or `invoices.refund` there. */
const reachesRefund = (a: AuthData, path: string | null): boolean =>
  path !== null && (can(a, "refunds.request", path) || can(a, "invoices.refund", path));

/** A coach clash reaches staff of the other session's branch and of the requesting one. */
function rowVisible(a: AuthData, r: Approval, root: string | null = null): boolean {
  if (r.kind === "refund") return hasInbox(a) && reachesRefund(a, refundPath(r, root));
  if (r.kind !== "schedule_conflict") return hasInbox(a) && inGrants(a, r.scopePath ?? null);
  const requester = String(r.payload.requesterBranchPath ?? "");
  return (
    reachesBranch(a.grantedPaths, clashBranchPath(r.scopePath ?? "")) ||
    (!!requester && reachesBranch(a.grantedPaths, requester))
  );
}

/**
 * Who decides a coach clash, approving or declining (CTO ruling 28 Nov 2026): a manager at the
 * other session (`events.manage` on its node), or whoever may cancel that very session
 * (`events.cancel` on the event, a head coach on their own team's session). A head coach elsewhere
 * in the branch no longer declines another team's request. Scheduling re-checks an approval's
 * move or cancel; a decline stops here, so this is its gate.
 */
function decidesClash(a: AuthData, r: Pick<Approval, "scopePath" | "payload">): boolean {
  const sessionPath = r.scopePath ?? "";
  const teamId = typeof r.payload.teamId === "string" ? r.payload.teamId : null;
  return (
    can(a, "events.manage", sessionPath) ||
    allowedOn(a, "events.cancel", {
      type: "event",
      id: String(r.payload.eventId ?? ""),
      scopePath: sessionPath,
      ownerIds: teamId ? [teamId] : [],
    })
  );
}

/**
 * A team's node as the object of a check. `own-teams` owns a team when one of the caller's grants
 * covers its node (coach grants are given on the team node, platform/service-kit/relations.ts `allowedOn`), so the
 * node's path is its key; a permission held unconditionally is checked at that node.
 */
const teamNode = (scopePath: string): CheckedObject => ({
  type: "team",
  id: scopePath,
  scopePath,
  ownerIds: [scopePath],
});

/**
 * Raising a request about an athlete (playing up) needs `approvals.request` on a team the athlete
 * is enrolled on (a coach: one of their own teams), or at the athlete's node when they are on no
 * team. The athlete and their teams are read from people, never from the request.
 */
async function requireRequestForAthlete(a: AuthData, athleteId: string): Promise<void> {
  const { athletes } = await people.athleteSummaries({ ids: [athleteId] });
  const athlete = athletes.find((x) => x.id === athleteId);
  if (!athlete)
    throw coded.notFound("front_desk_athlete_not_found", "that athlete isn't in this academy");
  if (athlete.teamPaths.some((p) => allowedOn(a, "approvals.request", teamNode(p)))) return;
  requireOn(a, "approvals.request", {
    type: "athlete",
    id: athleteId,
    scopePath: athlete.scopePath,
    ownerIds: [athleteId],
  });
}

function approvalView(
  a: AuthData,
  r: Approval,
  now: Date,
  root: string | null = null,
): ApprovalWire {
  const kind = r.kind as ApprovalKind;
  const clash = kind === "schedule_conflict";
  const refundAt = kind === "refund" ? refundPath(r, root) : null;
  const decide = clash
    ? decidesClash(a, r)
    : kind === "refund"
      ? refundAt !== null && can(a, DECIDE.refund, refundAt)
      : can(a, DECIDE[kind], r.scopePath ?? null);
  const seen = clash
    ? scheduleConflictView(
        {
          summary: r.summary,
          requestedByName: r.requestedByName,
          publicSummary: String(r.payload.publicSummary ?? ""),
          requesterBranchPath: String(r.payload.requesterBranchPath ?? ""),
        },
        a.grantedPaths,
      )
    : { summary: r.summary, requestedByName: r.requestedByName };
  return {
    id: r.id,
    kind,
    sourceId: r.sourceId,
    title: r.title,
    summary: seen.summary,
    requestedByName: seen.requestedByName,
    requestedAt: r.requestedAt.toISOString(),
    amount: r.amount ?? null,
    athlete: r.athlete ?? null,
    href: r.href,
    overdue: isApprovalOverdue(kind, r.requestedAt.toISOString(), now),
    priority: r.priority as "high" | "normal",
    can: decide ? { decide: true, blocker: null } : { decide: false, blocker: DECIDER_COPY[kind] },
    noteRequiredToReject: kind !== "leave",
  };
}

async function visibleRows(em: EntityManager, a: AuthData) {
  const rows = await em.find(ApprovalRow, { status: "pending" }, { limit: 1000 });
  const root = await rootForRefunds(rows);
  return {
    root,
    rows: rows.filter((r) => seesKind(a, r.kind as ApprovalKind) && rowVisible(a, r, root)),
  };
}

/** For the reception board's badge. */
export async function pendingApprovalCount(a: AuthData & { tenantID: string }): Promise<number> {
  const orm = await getOrm();
  return withTenant(orm, a, async (em) => (await visibleRows(em, a)).rows.length);
}

/** The inbox permission check that ran first (the caller's roles decide; sync). */
export const prepareApprovals = (a: AuthData, _q: { kind?: string }): void => requireInbox(a);

/** Everything waiting for a decision the caller can see. `approvals.view`. */
export async function approvalsHandler(
  { a, em }: ActionContext,
  q: { kind?: string },
  _prepared: void,
): Promise<ApprovalInboxWire> {
  const now = new Date();
  const seen = await visibleRows(em, a);
  const rows = sortApprovals(
    seen.rows.map((r) => approvalView(a, r, now, seen.root)) as (ApprovalWire & {
      priority: "high" | "normal";
    })[],
  );
  const counts = countApprovals(rows as unknown as Parameters<typeof countApprovals>[0]);
  return {
    rows: q.kind ? rows.filter((r) => r.kind === q.kind) : rows,
    counts,
    hiddenKinds: APPROVAL_KIND_ORDER.filter(
      (k) => !seesKind(a, k) || (!hasInbox(a) && k !== "schedule_conflict"),
    ),
  };
}

interface RaiseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  kind: string;
  reason: string;
  /** playing_up */
  athleteId?: string;
  athleteName?: string;
  teamId?: string;
  teamName?: string;
  scopePath?: string;
  /** discount */
  payerUserId?: string;
  payerName?: string;
  amountMinor?: number;
  currency?: string;
  /** leave */
  staffName?: string;
  from?: string;
  until?: string;
  /** schedule_conflict: the earlier session holding the coach; `scopePath` is the requester's team. */
  eventId?: string;
  resolution?: string;
  /** schedule_conflict + move: the earlier session's new time. */
  start?: string;
  end?: string;
}

/**
 * Raise a playing-up, discount or leave request. Staff holding `approvals.request` ask (every
 * staff role that could before the key existed; coaches on their own teams); a request about an
 * athlete or a team also needs it on that object (`requireOn`). The inbox shows it to whoever
 * decides it, and approving applies it in the owning module.
 */
export const raiseApprovalRequest = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/approvals/requests",
  },
  async (req: RaiseRequest): Promise<ApprovalWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      if (!holdsAsStaff(a, "approvals.request"))
        throw coded.permissionDenied(
          "front_desk_only_academy_staff_raise_requests",
          "only academy staff raise requests",
        );
      const reason = req.reason?.trim();
      if (!reason) throw coded.invalidArgument("front_desk_say_why", "say why");
      const base = {
        title: "",
        summary: reason,
        athlete: null as { id: string; name: string } | null,
        amount: null as { amountMinor: number; currency: string } | null,
        href: "/",
        payload: {} as Record<string, string | number | null>,
        scopePath: null as string | null,
      };
      if (req.kind === "playing_up") {
        if (!req.athleteId || !req.teamId)
          throw coded.invalidArgument(
            "front_desk_choose_athlete_and_older",
            "choose the athlete and the older team",
          );
        await requireRequestForAthlete(a, req.athleteId);
        Object.assign(base, {
          title: `Play up · ${req.athleteName ?? "Athlete"}`,
          summary: `→ ${req.teamName ?? "older team"} · ${reason}`,
          athlete: { id: req.athleteId, name: req.athleteName ?? "Athlete" },
          href: `/people/athletes/${req.athleteId}`,
          payload: { athleteId: req.athleteId, teamId: req.teamId },
          scopePath:
            req.scopePath && a.grantedPaths.some((g) => isWithin(req.scopePath!, g))
              ? req.scopePath
              : null,
        });
      } else if (req.kind === "discount") {
        if (!req.payerUserId || !req.amountMinor || req.amountMinor < 1 || !req.currency)
          throw coded.invalidArgument(
            "front_desk_give_family_and_amount",
            "give the family and the amount off",
          );
        const amount = { amountMinor: req.amountMinor, currency: req.currency };
        // The approver reads the title, and approving credits payerUserId: name it from people
        // (this tenant's guardians), never from the client's payerName.
        const { users } = await people.billingNames({ athleteIds: [], userIds: [req.payerUserId] });
        const payer = users.find((u) => u.userId === req.payerUserId);
        if (!payer)
          throw coded.notFound(
            "front_desk_that_family_is_not_payer",
            "that family isn't a payer in this academy",
          );
        Object.assign(base, {
          title: `Discount ${formatMoney(amount)} · ${payer.name || "Family"}`,
          amount,
          href: "/commerce/discounts",
          payload: { payerUserId: req.payerUserId },
        });
      } else if (req.kind === "leave") {
        if (!req.from || !req.until || req.until < req.from)
          throw coded.invalidArgument("front_desk_give_leave_dates", "give the leave dates");
        Object.assign(base, {
          title: `Leave · ${req.staffName ?? (await callerName(a))}`,
          summary: `${req.from} → ${req.until} · ${reason}`,
          href: "/people/staff",
          payload: { from: req.from, until: req.until },
        });
      } else if (req.kind === "schedule_conflict") {
        // D3: a coach is double-booked across two branches; first write wins unless the other
        // branch agrees to move or cancel its session. The session is read from scheduling,
        // never from the client, and its branch's staff decide.
        if (!req.eventId || !req.scopePath)
          throw coded.invalidArgument(
            "front_desk_choose_session_holding_coach",
            "choose the session holding the coach and your team",
          );
        if (!inGrants(a, req.scopePath))
          throw coded.permissionDenied(
            "front_desk_that_team_is_not_in_your",
            "that team isn't in your grants",
          );
        // The request is raised for the requesting team: the key on its node (a coach: their own).
        requireOn(a, "approvals.request", teamNode(req.scopePath));
        const info = await scheduling.sessionInfo({ eventId: req.eventId });
        if (info.event.status !== "scheduled")
          throw coded.failedPrecondition(
            "front_desk_that_session_is_no_longer_scheduled",
            "that session is no longer scheduled",
          );
        const why = checkScheduleConflictDraft({
          requesterScopePath: req.scopePath,
          otherScopePath: info.scopePath,
          resolution: req.resolution ?? "",
          start: req.start ?? null,
          end: req.end ?? null,
        });
        if (why) throw coded.invalidArgument("front_desk_invalid_argument", why);
        if (can(a, "events.manage", info.scopePath))
          throw coded.failedPrecondition(
            "front_desk_you_can_move_that_session",
            "you can move that session from the schedule",
          );
        const move = req.resolution === "move";
        const publicSummary = move
          ? `Move to ${formatRange(req.start!, req.end!, info.timeZone)}`
          : "Cancel it";
        Object.assign(base, {
          // Time only: neither branch's team, coach or athletes are named.
          title: `Coach clash · ${formatRange(info.event.startsAt, info.event.endsAt, info.timeZone)}`,
          summary: `${publicSummary} · ${reason}`,
          href: "/schedule",
          payload: {
            eventId: req.eventId,
            resolution: move ? "move" : "cancel",
            start: move ? req.start! : null,
            end: move ? req.end! : null,
            requesterBranchPath: clashBranchPath(req.scopePath),
            publicSummary,
            // The other session's team: who may decide it on that team (`decidesClash`).
            teamId: info.team.id,
          },
          scopePath: info.scopePath,
        });
      } else
        throw coded.invalidArgument(
          "front_desk_kind_is_playing_up_discount_leave",
          "kind is playing_up | discount | leave | schedule_conflict",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "raiseApprovalRequest",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const sourceId = newPublicId("approvalRequest");
          const result = await withTenant(orm, a, async (em) => {
            const now = new Date();
            const r = em.create(ApprovalRow, {
              id: `${req.kind}:${sourceId}`,
              tenantId: a.tenantID as never,
              kind: req.kind,
              sourceId,
              origin: "desk",
              scopePath: base.scopePath,
              status: "pending",
              title: base.title,
              summary: base.summary,
              requestedBy: a.userID,
              requestedByName: await callerName(a),
              requestedAt: now,
              amount: base.amount,
              athlete: base.athlete,
              href: base.href,
              priority: "normal",
              payload: base.payload,
              decidedBy: null,
              decidedAt: null,
              note: null,
              updatedAt: now,
            });
            await em.flush();
            return { view: approvalView(a, r, now), scopePath: base.scopePath, id: r.id };
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                result.scopePath ?? a.grantedPaths[0] ?? "",
                "approval",
                result.id,
                "create",
              ),
            ),
          );
          if (req.kind === "schedule_conflict" && result.scopePath)
            await notifyClashDeciders(result.id, result.scopePath);
          else await notifyApprovers(result.id, req.kind, result.scopePath, a.userID);
          return result.view;
        },
      );
    }),
);

/** Roles at the other session's branch that decide a coach clash. */
const CLASH_DECIDER_ROLES = new Set([HEAD_COACH, "branch_manager"]);

/**
 * Push the clash to the other branch's head coaches and managers. Kind-only copy (no team, child
 * or coach named); best-effort — the inbox row is the record, a failed hand-off never fails it.
 */
async function notifyClashDeciders(approvalId: string, sessionPath: string): Promise<void> {
  try {
    const { holders } = await iam.pathHolders({ scopePath: clashBranchPath(sessionPath) });
    const intents = staffIntents({
      kind: "approval_requested",
      recordId: approvalId,
      data: { approvalId, kind: "schedule_conflict" },
      recipientUserIds: holders.filter((h) => CLASH_DECIDER_ROLES.has(h.role)).map((h) => h.userId),
      at: new Date().toISOString(),
    });
    if (!intents.length) return;
    await notifications.emitIntents({
      intents: intents.map((i) => ({
        category: i.category,
        kind: i.kind,
        dedupeKey: i.dedupeKey,
        recipientUserId: i.recipientUserId,
        athleteId: null,
        title: i.title,
        body: i.body,
        createdAt: i.createdAt,
        data: scalarData(i.data),
      })),
    });
  } catch (e) {
    warn("frontdesk: coach-clash notification hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

async function decideOne(
  a: AuthData & { tenantID: string },
  id: string,
  approve: boolean,
  note: string | null,
  key: string,
): Promise<{
  id: string;
  scopePath: string;
  requestedBy: string | null;
  outcome: "approved" | "declined";
}> {
  const parsed = parseApprovalId(id);
  if (!parsed) throw coded.invalidArgument("front_desk_unknown_approval", "unknown approval");
  const orm = await getOrm();
  const { row, root } = await withTenant(orm, a, async (em) => {
    const r = await em.findOne(ApprovalRow, { id, status: "pending" });
    const rootPath = r ? await rootForRefunds([r]) : null;
    if (!r || !seesKind(a, parsed.kind) || !rowVisible(a, r, rootPath))
      throw coded.notFound(
        "front_desk_this_request_was_already_decided",
        "this request was already decided or withdrawn",
      );
    return { row: r, root: rootPath };
  });
  const view = approvalView(a, row, new Date(), root);
  const why = checkApprovalDecision(view, approve, note);
  if (why)
    throw view.can.decide
      ? coded.invalidArgument("front_desk_invalid_argument", why)
      : coded.permissionDenied("front_desk_permission_denied", why);
  const k = `${key}:${id}`;
  const src = parsed.sourceId;
  switch (parsed.kind) {
    case "refund": {
      const r = await commerce.decideRefunds({
        idempotencyKey: k,
        refundIds: [src],
        approve,
        note,
      });
      if (r.failed.length)
        throw coded.failedPrecondition("front_desk_failed_precondition", r.failed[0]!.message);
      break;
    }
    case "transfer":
      await people.decideTransfer({
        idempotencyKey: k,
        transferId: src,
        decision: approve ? "approve" : "reject",
        ...(note ? { note } : {}),
      });
      break;
    case "document":
      if (approve) await people.verifyDocument({ idempotencyKey: k, documentId: src });
      else
        await people.rejectDocument({
          idempotencyKey: k,
          documentId: src,
          reason: note?.trim() || "Returned by the front desk — please upload a new copy",
        });
      break;
    case "playing_up":
      if (approve)
        // The M2 override itself: owner / admin only, checked again by people.
        await people.enrollAthlete({
          idempotencyKey: k,
          athleteId: String(row.payload.athleteId),
          teamId: String(row.payload.teamId),
          ageOverride: true,
        });
      break;
    case "discount":
      // The discount lands as a promo credit lot in the family's wallet; commerce applies wallet
      // credit to their invoices and checks `wallet.adjust` + audits on its side.
      if (approve) {
        if (!row.amount || !row.payload.payerUserId)
          throw coded.failedPrecondition(
            "front_desk_this_request_has_no_family",
            "this request has no family or amount to credit",
          );
        await commerce.adjustWallet({
          idempotencyKey: k,
          payerUserId: String(row.payload.payerUserId),
          amountMinor: row.amount.amountMinor,
          currency: row.amount.currency,
          source: "promo",
          reason: `Approved discount: ${row.summary}`.slice(0, 500),
        });
      }
      break;
    case "leave":
      // Leave blocks the requester's staff calendar in scheduling for the whole days asked.
      if (approve) {
        if (!row.requestedBy)
          throw coded.failedPrecondition(
            "front_desk_this_request_has_no_requester",
            "this request has no requester",
          );
        await scheduling.recordStaffLeave({
          userId: row.requestedBy,
          from: String(row.payload.from),
          until: String(row.payload.until),
        });
      }
      break;
    case "extra_session":
      // Spec 058 E.28: approve → commerce invoices the extra; decline → it is waived with the
      // note as the reason (audited there). Commerce refuses an extra already decided.
      await commerce.decideExtraSession({
        idempotencyKey: k,
        id: src,
        decision: approve ? "approve" : "waive",
        ...(note?.trim() ? { reason: note.trim() } : {}),
      });
      break;
    case "schedule_conflict": {
      // Approving frees the coach through scheduling's own move / cancel (which checks the
      // decider's rights on that session and runs the conflict engine again); declining keeps
      // first-write-wins. Families read the cancel reason: it names no other branch.
      if (!approve) break;
      const eventId = String(row.payload.eventId);
      if (row.payload.resolution === "move")
        await scheduling.moveSession({
          idempotencyKey: k,
          eventId,
          start: String(row.payload.start),
          end: String(row.payload.end),
          acknowledgeWarnings: true,
        });
      else
        await scheduling.cancelSession({
          idempotencyKey: k,
          eventId,
          reason: "The coach is needed at another session — sorry for the change",
        });
      break;
    }
  }
  await withTenant(orm, a, async (em) => {
    await lockApproval(em, id);
    const r = await em.findOne(ApprovalRow, { id });
    if (!r) return;
    r.status = "closed";
    r.decidedBy = a.userID;
    r.decidedAt = new Date();
    r.note = note;
    r.updatedAt = new Date();
    r.payload = { ...r.payload, outcome: approve ? "approved" : "declined" };
    await em.flush();
  });
  await recordAudit(a, a.tenantID, {
    action: "approval_request.decided",
    scopePath: row.scopePath ?? a.grantedPaths[0] ?? "root",
    target: { type: "approval_request", id, label: APPROVAL_KINDS[parsed.kind].label },
    changes: [{ field: "outcome", after: approve ? "approved" : "declined", class: "public" }],
    reason: note,
    idempotencyKey: k,
  });
  return {
    id,
    scopePath: row.scopePath ?? a.grantedPaths[0] ?? "root",
    requestedBy: row.requestedBy ?? null,
    outcome: approve ? ("approved" as const) : ("declined" as const),
  };
}

/** Decide up to 50 requests; each through its owning module. `approvals.view`. */
export const decideApprovals = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/approvals/decide",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    approvalIds: string[];
    approve: boolean;
    note?: string | null;
  }): Promise<DecideApprovalResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requireInbox(a);
      if (!req.approvalIds.length)
        throw coded.invalidArgument(
          "front_desk_select_at_least_one_request",
          "select at least one request",
        );
      if (req.approvalIds.length > 50)
        throw coded.invalidArgument("front_desk_most_50_at_time", "at most 50 at a time");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "decideApprovals",
          key: req.idempotencyKey,
        },
        async () => {
          const ok: string[] = [];
          const failed: { id: string; message: string }[] = [];
          const decided: Awaited<ReturnType<typeof decideOne>>[] = [];
          for (const id of req.approvalIds)
            try {
              const result = await decideOne(
                a,
                id,
                req.approve,
                req.note?.trim() || null,
                req.idempotencyKey,
              );
              decided.push(result);
              ok.push(id);
            } catch (e) {
              failed.push({ id, message: e instanceof Error ? e.message : String(e) });
            }
          // Publish one message per decided approval
          for (const { id, scopePath } of decided) {
            await announce(
              recordChanged.publish(recordChange(a.tenantID, scopePath, "approval", id, "update")),
            );
          }
          // The requesters hear the outcome (in-app + push). After the decisions committed;
          // best effort, and never the decider themselves.
          await notifyRequesters(decided, a.userID);
          return { ok, failed };
        },
      );
    }),
);

/** Approval decided: the requester is told approved / declined, nothing else (no names, no note). */
async function notifyRequesters(decided: DecidedApproval[], deciderUserId: string): Promise<void> {
  try {
    const intents = requesterIntents(decided, deciderUserId, new Date().toISOString());
    if (intents.length) await notifications.emitIntents({ intents: intents.map(wireOf) });
  } catch (e) {
    warn("frontdesk: approval decision notification hand-off failed", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}

/** An intent's `data` bag as the wire's scalar map; the producers only ever put scalars in it. */
const scalarData = (data: unknown): Record<string, string | number | boolean | null> =>
  data as Record<string, string | number | boolean | null>;

const wireOf = (i: NotificationIntent) => ({
  category: i.category,
  kind: i.kind,
  dedupeKey: i.dedupeKey,
  recipientUserId: i.recipientUserId,
  athleteId: null,
  title: i.title,
  body: i.body,
  createdAt: i.createdAt,
  data: scalarData(i.data),
});

/**
 * A request was raised: whoever can open and decide it hears that one is waiting, kind only:
 * holders of `approvals.view` whose grant covers the request's scope. A tenant-wide request (no
 * scope) is covered only by a grant on the academy root, so a branch-scoped approver is not told
 * about it (`approversScope`). The requester is left out. A coach clash is addressed to the other
 * branch's deciders instead (`notifyClashDeciders`). Best effort, after the request committed.
 */
async function notifyApprovers(
  approvalId: string,
  kind: string,
  scopePath: string | null,
  requesterUserId: string,
): Promise<void> {
  try {
    const coversPath = await approversScope(
      scopePath,
      async () => (await tenancy.rootScope()).path,
    );
    const { holders } = await iam.permissionHolders({ permission: "approvals.view", coversPath });
    const intents = approverIntents({
      approvalId,
      kind,
      holderUserIds: holders.map((h) => h.userId),
      requesterUserId,
      at: new Date().toISOString(),
    });
    if (intents.length) await notifications.emitIntents({ intents: intents.map(wireOf) });
  } catch (e) {
    warn("frontdesk: approvers notification hand-off failed", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}

// --- the read model: owners' events ------------------------------------------------------------

/** Serialise every writer of one approval row (released at commit); take it BEFORE reading the row. */
export async function lockApproval(em: EntityManager, id: string) {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `front-desk:approval:${id}`,
  ]);
}

async function upsert(
  tenantId: string,
  id: string,
  pending: boolean,
  fill: () => Omit<
    Approval,
    "id" | "tenantId" | "status" | "decidedBy" | "decidedAt" | "note" | "updatedAt"
  >,
  skip?: (row: Approval | null) => boolean,
) {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    // Pub/sub is at-least-once and staff decide concurrently: serialise per approval so a delivery
    // never writes back a stale read, and re-check `skip` against the row as it is under the lock.
    await lockApproval(em, id);
    const r = await em.findOne(ApprovalRow, { id });
    if (skip?.(r)) return;
    const now = new Date();
    if (!r) {
      if (!pending) return;
      em.create(ApprovalRow, {
        ...fill(),
        id,
        tenantId: tenantId as never,
        status: "pending",
        decidedBy: null,
        decidedAt: null,
        note: null,
        updatedAt: now,
      });
    } else {
      Object.assign(r, fill());
      r.status = pending ? "pending" : "closed";
      r.updatedAt = now;
    }
    await em.flush();
  });
}

export async function onRefundChanged(m: RefundChangedV1): Promise<void> {
  // A failed card refund (S.77) waits here too: approving credits the family's wallet instead,
  // declining closes it (settled outside the app). A redelivered event never reopens a decision.
  // The outbox delivers out of order too: a late `requested` / `processed` must not overwrite a
  // recorded failure, or a redelivered `failed` would then reopen the decided row.
  const failed = m.kind === "failed";
  const id = `refund:${m.refundId}`;
  const amount = formatMoney({
    amountMinor: m.amount.amountMinor,
    currency: m.amount.currency,
  } as never);
  await upsert(
    m.tenantId,
    id,
    m.kind === "requested" || failed,
    () => ({
      kind: "refund",
      sourceId: m.refundId,
      origin: "event",
      // F-03: the refund's scope (absent on events published before it was carried).
      scopePath: m.scopePath ?? null,
      title: `${failed ? "Card refund failed" : "Refund"} ${amount} · ${m.orderId ?? m.invoiceId ?? "payment"}`,
      summary: failed
        ? "The card couldn't take it back. Approve to credit the family's wallet instead, or decline to close it once settled another way."
        : `To ${m.destination === "wallet" ? "the family's wallet" : "the card"}`,
      requestedBy: null,
      requestedByName: "Commerce",
      requestedAt: new Date(m.occurredAt),
      amount: { amountMinor: m.amount.amountMinor, currency: m.amount.currency },
      athlete: null,
      href: "/refunds",
      priority: failed ? "high" : "normal",
      payload: { payerUserId: m.payerUserId, event: m.kind },
    }),
    (row) => {
      const event = row?.payload.event;
      return (
        (event === "resolved" && m.kind !== "resolved") ||
        (event === "failed" && !failed && m.kind !== "resolved") ||
        (failed && row?.status === "closed" && event === "failed")
      );
    },
  );
}

/**
 * Spec 058 E.28: an extra session waiting for staff review is a row here; any other status
 * (invoiced, waived, voided, back to the family's authorization) closes it. Ids and the amount
 * only — the athlete's name stays with people; the row links to Finance › Exceptions.
 */
export async function onExtraSessionChanged(m: ExtraSessionChangedV1): Promise<void> {
  const amount = m.amount
    ? formatMoney({ amountMinor: m.amount.amountMinor, currency: m.amount.currency } as never)
    : null;
  await upsert(m.tenantId, `extra_session:${m.extraId}`, m.status === "pending_review", () => ({
    kind: "extra_session",
    sourceId: m.extraId,
    origin: "event",
    scopePath: null,
    title: `Extra session · attended ${m.attendedOn}`,
    summary:
      m.flag === "no_price"
        ? "No pay-as-you-go price for this programme — set one in Settings › Pricing, or waive it"
        : m.flag === "no_payer"
          ? "No paying guardian is linked — link one before approving, or waive it"
          : m.flag === "policy_breach"
            ? `Attended without a booking although extras are refused${amount ? ` · ${amount}` : ""}`
            : `Approve to invoice${amount ? ` ${amount}` : ""}, or waive it with a reason`,
    requestedBy: null,
    requestedByName: "Attendance",
    requestedAt: new Date(m.occurredAt),
    amount: m.amount ? { amountMinor: m.amount.amountMinor, currency: m.amount.currency } : null,
    athlete: null,
    href: `/finance/exceptions?athleteId=${encodeURIComponent(m.athleteId)}`,
    priority: m.flag === "policy_breach" ? "high" : "normal",
    payload: { athleteId: m.athleteId, sessionId: m.sessionId, status: m.status },
  }));
}

export async function onTransferChanged(m: TransferChangedV1): Promise<void> {
  const soon = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
  await upsert(m.tenantId, `transfer:${m.transferId}`, m.status === "requested", () => ({
    kind: "transfer",
    sourceId: m.transferId,
    origin: "event",
    scopePath: m.scopePath,
    title: `Transfer · ${m.athleteName}`,
    summary: `${m.fromTeamName} → ${m.toTeamName}${m.fromBranchName !== m.toBranchName ? ` (${m.toBranchName})` : ""} · from ${m.effectiveOn}`,
    requestedBy: null,
    requestedByName: m.requestedByName,
    requestedAt: new Date(m.requestedAt),
    amount: null,
    athlete: { id: m.athleteId, name: m.athleteName },
    href: `/people/athletes/${m.athleteId}`,
    priority: m.effectiveOn <= soon ? "high" : "normal",
    payload: {},
  }));
}

export async function onDocumentChanged(m: DocumentChangedV1): Promise<void> {
  const type = DOCUMENT_TYPES[m.type as DocumentType]?.label ?? "Document";
  await upsert(m.tenantId, `document:${m.documentId}`, m.state === "pending", () => ({
    kind: "document",
    sourceId: m.documentId,
    origin: "event",
    scopePath: m.scopePath,
    title: `Verify ${type.toLowerCase()} · ${m.athleteName}`,
    summary: `${m.label ?? type}${m.expiresOn ? ` · expires ${m.expiresOn}` : ""} · added by ${m.uploadedByName}`,
    requestedBy: null,
    requestedByName: m.uploadedByName,
    requestedAt: new Date(m.uploadedAt),
    amount: null,
    athlete: { id: m.athleteId, name: m.athleteName },
    href: `/people/athletes/${m.athleteId}`,
    // A medical form gates eligibility — it goes to the top.
    priority: m.type === "medical_form" ? "high" : "normal",
    payload: {},
  }));
}

/** Open invoices per payer, for the walk-in lookup's balance. */
export async function onInvoiceChanged(m: InvoiceChangedV1): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: m.tenantId }, async (em) => {
    const open = !["paid", "voided"].includes(m.kind);
    const r = await em.findOne(InvoiceRefRow, { invoiceId: m.invoiceId });
    if (r) {
      r.open = open;
      r.amountDueMinor = m.amountDue.amountMinor;
      r.currency = m.amountDue.currency;
      r.dueOn = m.dueOn;
      r.updatedAt = new Date();
    } else
      em.create(InvoiceRefRow, {
        invoiceId: m.invoiceId,
        tenantId: m.tenantId as never,
        payerUserId: m.payerUserId,
        amountDueMinor: m.amountDue.amountMinor,
        currency: m.amountDue.currency,
        open,
        dueOn: m.dueOn,
        updatedAt: new Date(),
      });
    await em.flush();
  });
}

/*
 * The subscriptions are written by hand, not generated: a subscription in a generated file is not
 * registered in an `encore test` process (it imports only the files a test calls), so its
 * messages were never delivered.
 */
export const _refunds = new Subscription(refundChanged, "frontdesk-approvals-refunds", {
  handler: onRefundChanged,
});

export const _extraSessions = new Subscription(
  extraSessionChanged,
  "frontdesk-approvals-extra-sessions",
  {
    handler: onExtraSessionChanged,
  },
);

export const _transfers = new Subscription(transferChanged, "frontdesk-approvals-transfers", {
  handler: onTransferChanged,
});

export const _documents = new Subscription(documentChanged, "frontdesk-approvals-documents", {
  handler: onDocumentChanged,
});

export const _invoices = new Subscription(invoiceChanged, "frontdesk-invoices", {
  handler: onInvoiceChanged,
});
