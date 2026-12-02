import {
  ageGroupFor,
  checkEndEnrollment,
  checkTransferCompletion,
  checkTransferRequest,
  checkTransferTransition,
  defaultCarryOver,
  isIsoDate,
  OPEN_TRANSFER_STATUSES,
  planTransferCompletion,
  transferKind,
  type AthleteStatus,
  type Enrollment,
  type EnrollmentEndReason,
  type TransferStatus,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { consoleRolesWith } from "@academorix/iam";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import {
  loadViewer,
  visibleAthlete,
  type Caller,
  type Viewer,
} from "../../athletes/services/access.service";
import { teamOr404 } from "../../athletes/actions/athletes.action";
import { recordAudit, recordSystemAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  actorOf,
  activeOnTeam,
  createEnrollment,
  enrollmentBlocker,
  lockTeam,
  publishEnrollment,
  type Actor,
} from "../../athletes/services/core.service";
import {
  AthleteRow,
  DocumentRow,
  EnrollmentRow,
  TransferRow,
  type Athlete,
  type EnrollmentEntity,
  type TeamRef,
  type TransferEntity,
} from "../../../database/entities/entities";
import { markSweepDue } from "../../crm/functions/shared.function";
import { enrollmentFieldDefs, fieldsForSport, mergeOrThrow } from "./custom-fields.action";
import { transferChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import {
  eligibilityFor,
  eligibilityWire,
  enrollmentWire,
  loadBundle,
  teamRefWire,
  today,
  transferView,
} from "../../athletes/services/views.service";
import type {
  EligibilityPreviewWire,
  EnrollmentWire,
  TransferPreviewWire,
  TransferViewWire,
} from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";
import { callerName } from "../../athletes/actions/caller-name";

/*
 * Placements: enroll, end an enrollment, and transfers (requested → approved → completed, or
 * rejected / cancelled). Completing never mutates history: the old enrollment closes on the
 * effective date (`endReason: transfer`), a new one opens on the target team. Approved
 * transfers whose date has come are completed by the scheduled sweep.
 */

const END_REASONS: EnrollmentEndReason[] = ["left", "season_end", "removed", "archived", "other"];

async function enrollmentOr404(em: EntityManager, id: string): Promise<EnrollmentEntity> {
  fromPublicId("enrollment", id);
  const e = await em.findOne(EnrollmentRow, { id: id as never }, { filters: { scope: false } });
  if (!e) throw coded.notFound("people_enrollment_not_found", "enrollment not found");
  return e;
}

async function transferOr404(em: EntityManager, id: string): Promise<TransferEntity> {
  fromPublicId("transfer", id);
  const t = await em.findOne(TransferRow, { id: id as never }, { filters: { scope: false } });
  if (!t) throw coded.notFound("people_transfer_not_found", "transfer not found");
  return t;
}

async function transferViewOf(em: EntityManager, v: Viewer, t: TransferEntity) {
  const b = await loadBundle(em, [t.athleteId]);
  return transferView(t, b, v);
}

// --- enroll / end ------------------------------------------------------------------------------

interface EnrollRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  teamId: string;
  squadRole?: string;
  jerseyNumber?: number | null;
  startedOn?: string;
  /** Owner / admin only: outside the age group (playing up). */
  ageOverride?: boolean;
  /**
   * The academy's custom fields (row 2.52b), validated against structure's definitions for the
   * team's sport. Sent by forms that show the fields — only then are required fields enforced.
   */
  customAttributes?: Record<string, string | number | boolean>;
}

/** `enrollAthlete`. `athletes.enroll` on the team; capacity, duplicates, jersey and age. */
export const enrollAthlete = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/enrollments" },
  async (req: EnrollRequest): Promise<EnrollmentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      if (req.squadRole && !["player", "captain", "trialist"].includes(req.squadRole))
        throw coded.invalidArgument("people_unknown_squad_role", "unknown squad role");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "enrollAthlete",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          // Read before the transaction: a sync call shouldn't hold the team lock.
          const defs = req.customAttributes ? await enrollmentFieldDefs() : null;
          const e = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete, activeTeamIds } = await visibleAthlete(em, v, req.athleteId);
            const team = await teamOr404(em, req.teamId);
            if (!can(a, "athletes.enroll", team.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_enroll_athletes",
                "your role can't enroll athletes on this team",
              );
            const attributes =
              defs && req.customAttributes
                ? mergeOrThrow(fieldsForSport(defs, team.sportKey), {}, req.customAttributes)
                : undefined;
            await lockTeam(em, team.id);
            const { why } = await enrollmentBlocker(em, a, athlete, team, {
              jerseyNumber: req.jerseyNumber ?? null,
              ageOverride: req.ageOverride,
            });
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            const enrollment = await createEnrollment(
              em,
              a.tenantID,
              athlete,
              team,
              {
                squadRole: req.squadRole as never,
                jerseyNumber: req.jerseyNumber ?? null,
                startedOn: req.startedOn,
                attributes,
              },
              await actorOf(a),
              activeTeamIds.length > 0,
            );
            await em.flush();
            return enrollment;
          });
          await publishEnrollment(a.tenantID, e, "started");
          await recordAudit(a, a.tenantID, {
            action: "enrollment.created",
            scopePath: e.scopePath,
            target: { type: "enrollment", id: e.id, label: null, athleteId: e.athleteId },
            changes: [
              { field: "teamId", after: e.teamId, class: "public" },
              { field: "jerseyNumber", after: e.jerseyNumber ?? null, class: "public" },
              ...(req.ageOverride ? [{ field: "ageOverride", after: true, class: "public" }] : []),
              ...(req.customAttributes
                ? [
                    {
                      field: "customAttributes",
                      after: Object.keys(e.attributes).sort(),
                      class: "public",
                    },
                  ]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return enrollmentWire(e);
        },
      );
    }),
);

interface EndEnrollmentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  enrollmentId: string;
  reason: string;
  endedOn?: string;
}

/** `endEnrollment` (not for transfers). Refused while a transfer out of it is open. */
export const endEnrollment = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/enrollments/:enrollmentId/end",
  },
  async (req: EndEnrollmentRequest): Promise<EnrollmentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      if (!END_REASONS.includes(req.reason as EnrollmentEndReason))
        throw coded.invalidArgument(
          "people_invalid_argument",
          req.reason === "transfer"
            ? "use a transfer to move an athlete between teams"
            : "unknown reason",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "endEnrollment",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const e = await withTenant(orm, a, async (em) => {
            const enrollment = await enrollmentOr404(em, req.enrollmentId);
            const v = await loadViewer(em, a);
            await visibleAthlete(em, v, enrollment.athleteId);
            if (!can(a, "athletes.enroll", enrollment.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_end_enrollments",
                "your role can't end enrollments",
              );
            const open = await em.count(
              TransferRow,
              {
                fromEnrollmentId: enrollment.id as never,
                status: { $in: [...OPEN_TRANSFER_STATUSES] },
              },
              { filters: { scope: false } },
            );
            if (open)
              throw coded.failedPrecondition(
                "people_resolve_open_transfer_out",
                "resolve the open transfer out of this team first",
              );
            const endedOn = req.endedOn ?? today();
            const why = checkEndEnrollment(
              { startedOn: enrollment.startedOn, endedOn: enrollment.endedOn ?? null },
              endedOn,
              req.reason as EnrollmentEndReason,
            );
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            enrollment.endedOn = endedOn;
            enrollment.endReason = req.reason;
            enrollment.updatedAt = new Date();
            // A freed place goes to the team's waitlist on the next sweep.
            await markSweepDue(em, a.tenantID);
            await em.flush();
            return enrollment;
          });
          await publishEnrollment(a.tenantID, e, "ended");
          await recordAudit(a, a.tenantID, {
            action: "enrollment.ended",
            scopePath: e.scopePath,
            target: { type: "enrollment", id: e.id, label: null, athleteId: e.athleteId },
            changes: [
              { field: "endedOn", after: e.endedOn, class: "public" },
              { field: "endReason", after: e.endReason, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return enrollmentWire(e);
        },
      );
    }),
);

// --- previews ----------------------------------------------------------------------------------

interface EligibilityPreviewRequest {
  teamId: string;
  dateOfBirth?: string;
  documents?: { type: string; expiresOn?: string | null }[];
  athleteId?: string;
}

/** Create-flow step "Enrollment": age + documents + medical for a placement. No writes. */
export const eligibilityPreview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/eligibility-preview",
  },
  async (req: EligibilityPreviewRequest): Promise<EligibilityPreviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      requirePermission(a, "athletes.view", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const team = await teamOr404(em, req.teamId);
        let athlete: Athlete | null = null;
        if (req.athleteId) {
          const v = await loadViewer(em, a);
          athlete = (await visibleAthlete(em, v, req.athleteId)).athlete;
        }
        const dob = req.dateOfBirth ?? athlete?.dateOfBirth;
        if (!dob || !isIsoDate(dob))
          throw coded.invalidArgument(
            "people_date_of_birth_or_athleteid",
            "a date of birth (or athleteId) is required",
          );
        const stored = athlete
          ? await em.find(DocumentRow, { athleteId: athlete.id as never, archivedAt: null })
          : [];
        const docs = [
          ...stored.map((d) => ({
            id: d.id as string,
            type: d.type,
            expiresOn: d.expiresOn ?? null,
          })),
          ...(req.documents ?? []).map((d, i) => ({
            id: `doc_draft_${i + 1}`,
            type: d.type,
            expiresOn: d.expiresOn ?? null,
          })),
        ];
        const result = eligibilityFor({ dateOfBirth: dob }, team, docs);
        const onTeam = await activeOnTeam(em, team.id);
        const { why, ageFail } = await enrollmentBlocker(
          em,
          a,
          athlete ?? { id: "", firstName: "This athlete", status: "active", dateOfBirth: dob },
          team,
          {},
        );
        const structural = why && (!ageFail || !why.endsWith(ageFail)) ? why : null;
        return {
          team: {
            ...teamRefWire(team),
            branchName: team.branchName,
            seasonId: team.seasonId,
            seasonName: team.seasonName,
            capacity: team.capacity,
            enrolled: onTeam.length,
          },
          ageGroupForDob: ageGroupFor(dob, team.ageRule?.cutoff ?? today()),
          result: eligibilityWire(result),
          enrollmentBlockedReason: structural ?? ageFail,
          canOverrideAge:
            !structural && !!ageFail && can(a, "athletes.override_age", team.scopePath),
        };
      });
    }),
);

interface TransferPreviewRequest {
  enrollmentId: Query<"enrollmentId">;
  toTeamId: Query<"toTeamId">;
  effectiveOn: Query<"effectiveOn">;
}

async function transferBlocker(
  em: EntityManager,
  athlete: Athlete,
  from: EnrollmentEntity,
  fromTeam: TeamRef,
  toTeam: TeamRef,
  effectiveOn: string,
  reason: string,
): Promise<string | null> {
  const athleteActive = await em.find(
    EnrollmentRow,
    { athleteId: athlete.id as never, endedOn: null },
    { filters: { scope: false } },
  );
  const transfers = await em.find(
    TransferRow,
    { athleteId: athlete.id as never },
    { filters: { scope: false } },
  );
  const toCount = (await activeOnTeam(em, toTeam.id)).length;
  return checkTransferRequest({
    athlete: { firstName: athlete.firstName, status: athlete.status as AthleteStatus },
    from: {
      id: from.id as never,
      teamId: from.teamId as never,
      sportKey: from.sportKey as never,
      startedOn: from.startedOn,
      endedOn: from.endedOn ?? null,
    },
    fromTeam: { id: fromTeam.id as never, name: fromTeam.name },
    toTeam: {
      id: toTeam.id as never,
      name: toTeam.name,
      sportKey: toTeam.sportKey as never,
      status: toTeam.status as "active",
      capacity: toTeam.capacity,
    },
    toSeason: { name: toTeam.seasonName, status: toTeam.seasonStatus as never },
    athleteEnrollments: athleteActive.map((e) => ({ teamId: e.teamId as never })),
    toTeamCount: toCount,
    transfers: transfers.map((t) => ({
      fromEnrollmentId: t.fromEnrollmentId as never,
      status: t.status as TransferStatus,
    })),
    effectiveOn,
    reason,
  });
}

const kindOf = (from: TeamRef, to: TeamRef) =>
  transferKind(
    { branchScopeId: from.branchScopeId as never },
    { branchScopeId: to.branchScopeId as never },
  );

/** Transfer-flow steps "To" / "What carries over". No writes. */
export const transferPreview = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/transfer-preview" },
  async (req: TransferPreviewRequest): Promise<TransferPreviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      requirePermission(a, "athletes.view", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const from = await enrollmentOr404(em, req.enrollmentId);
        const v = await loadViewer(em, a);
        const { athlete } = await visibleAthlete(em, v, from.athleteId);
        const fromTeam = await teamOr404(em, from.teamId);
        const toTeam = await teamOr404(em, req.toTeamId);
        const blockedReason = await transferBlocker(
          em,
          athlete,
          from,
          fromTeam,
          toTeam,
          req.effectiveOn,
          "(preview)",
        );
        const kind = kindOf(fromTeam, toTeam);
        const docs = await em.find(DocumentRow, {
          athleteId: athlete.id as never,
          archivedAt: null,
        });
        const place = (t: TeamRef) => ({
          team: teamRefWire(t),
          branchName: t.branchName,
          seasonName: t.seasonName,
        });
        return {
          kind,
          from: place(fromTeam),
          to: place(toTeam),
          carryOver: defaultCarryOver(kind),
          eligibility: eligibilityWire(
            eligibilityFor(
              athlete,
              toTeam,
              docs.map((d) => ({
                id: d.id as string,
                type: d.type,
                expiresOn: d.expiresOn ?? null,
              })),
            ),
          ),
          blockedReason,
          approverRoles: consoleRolesWith("transfers.approve"),
          canRequest: can(a, "transfers.request", fromTeam.scopePath) && blockedReason === null,
        };
      });
    }),
);

// --- transfers ---------------------------------------------------------------------------------

interface TransfersRequest {
  /** requested | approved | rejected | completed | cancelled | open */
  status?: Query<"status">;
  athleteId?: Query<"athleteId">;
}

/** `adminTransfers` — the approval queue (`open` = requested + approved), newest first. */
export const listTransfers = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/transfers" },
  async (req: TransfersRequest): Promise<{ transfers: TransferViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      requirePermission(a, "athletes.view", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const where: Record<string, unknown> = {};
        if (req.status === "open") where.status = { $in: [...OPEN_TRANSFER_STATUSES] };
        else if (req.status) where.status = req.status;
        if (req.athleteId) where.athleteId = req.athleteId;
        const rows = await em.find(TransferRow, where, {
          orderBy: { requestedAt: "desc" },
          limit: 500,
        });
        const v = await loadViewer(em, a);
        const b = await loadBundle(
          em,
          rows.map((t) => t.athleteId),
        );
        return { transfers: rows.map((t) => transferView(t, b, v)) };
      });
    }),
);

interface RequestTransferRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  enrollmentId: string;
  toTeamId: string;
  effectiveOn: string;
  reason: string;
  carryOver?: { attributes?: boolean; squadRole?: boolean; jerseyNumber?: boolean };
}

/** Tells front-desk's approvals inbox (and any other reader) where a transfer stands. */
async function publishTransferChanged(
  tenantId: string,
  t: {
    id: string;
    scopePath: string;
    athleteId: string;
    status: string;
    effectiveOn: string;
    requestedByName?: string | null;
    requestedBy?: string | null;
    requestedAt: Date;
  },
  view: {
    athleteName: string;
    fromTeam: { name: string };
    toTeam: { name: string };
    fromBranchName: string;
    toBranchName: string;
  },
) {
  await transferChanged.publish({
    version: 1,
    dedupeKey: `transfer-changed:${t.id}:${t.status}`,
    tenantId,
    scopePath: t.scopePath,
    transferId: t.id,
    status: t.status,
    athleteId: t.athleteId,
    athleteName: view.athleteName,
    fromTeamName: view.fromTeam.name,
    toTeamName: view.toTeam.name,
    fromBranchName: view.fromBranchName,
    toBranchName: view.toBranchName,
    effectiveOn: t.effectiveOn,
    requestedByName: t.requestedByName ?? "",
    requestedByUserId: t.requestedBy ?? null,
    requestedAt: t.requestedAt.toISOString(),
    occurredAt: new Date().toISOString(),
  });
  // Live: the transfers table refreshes (ids only).
  await announce(
    recordChanged.publish(
      recordChange(
        tenantId,
        t.scopePath,
        "transfer",
        t.id,
        t.status === "requested" ? "create" : "update",
      ),
    ),
  );
}

/** `requestTransfer`. `transfers.request` on the source team; approval always follows. */
export const requestTransfer = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/transfers" },
  async (req: RequestTransferRequest): Promise<TransferViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "requestTransfer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { t, view } = await withTenant(orm, a, async (em) => {
            const from = await enrollmentOr404(em, req.enrollmentId);
            const v = await loadViewer(em, a);
            const { athlete } = await visibleAthlete(em, v, from.athleteId);
            const fromTeam = await teamOr404(em, from.teamId);
            const toTeam = await teamOr404(em, req.toTeamId);
            if (!can(a, "transfers.request", fromTeam.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_request_transfers",
                "your role can't request transfers",
              );
            const why = await transferBlocker(
              em,
              athlete,
              from,
              fromTeam,
              toTeam,
              req.effectiveOn,
              req.reason,
            );
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            const kind = kindOf(fromTeam, toTeam);
            const transfer = em.create(TransferRow, {
              id: newPublicId("transfer"),
              tenantId: a.tenantID as never,
              scopeId: fromTeam.scopeId as never,
              scopePath: fromTeam.scopePath,
              athleteId: athlete.id as never,
              kind,
              fromEnrollmentId: from.id as never,
              fromTeamId: fromTeam.id as never,
              toTeamId: toTeam.id as never,
              fromBranchScopeId: fromTeam.branchScopeId as never,
              toBranchScopeId: toTeam.branchScopeId as never,
              effectiveOn: req.effectiveOn,
              reason: req.reason.trim(),
              carryOver: { ...defaultCarryOver(kind), ...req.carryOver },
              status: "requested",
              requestedBy: a.userID as never,
              requestedByName: await callerName(a),
              requestedAt: new Date(),
              decidedBy: null,
              decidedByName: null,
              decidedAt: null,
              decisionNote: null,
              completedBy: null,
              completedAt: null,
              toEnrollmentId: null,
            });
            await em.flush();
            return { t: transfer, view: await transferViewOf(em, v, transfer) };
          });
          await recordAudit(a, a.tenantID, {
            action: "transfer.requested",
            scopePath: t.scopePath,
            target: { type: "transfer", id: t.id, label: view.toTeam.name, athleteId: t.athleteId },
            changes: [
              { field: "toTeamId", after: t.toTeamId, class: "public" },
              { field: "effectiveOn", after: t.effectiveOn, class: "public" },
              { field: "kind", after: t.kind, class: "public" },
            ],
            reason: t.reason,
            idempotencyKey: req.idempotencyKey,
          });
          await publishTransferChanged(a.tenantID, t, view);
          return view;
        },
      );
    }),
);

interface DecideTransferRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  transferId: string;
  /** approve | reject (note required) | cancel */
  decision: string;
  note?: string;
}

/** approve / reject: `transfers.approve`; cancel: the requester or an approver. */
export const decideTransfer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/transfers/:transferId/decision",
  },
  async (req: DecideTransferRequest): Promise<TransferViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      const to: TransferStatus | null =
        req.decision === "approve"
          ? "approved"
          : req.decision === "reject"
            ? "rejected"
            : req.decision === "cancel"
              ? "cancelled"
              : null;
      if (!to)
        throw coded.invalidArgument(
          "people_decision_is_approve_reject_or_cancel",
          "decision is approve, reject or cancel",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "decideTransfer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { t, view, from } = await withTenant(orm, a, async (em) => {
            const transfer = await transferOr404(em, req.transferId);
            const v = await loadViewer(em, a);
            await visibleAthlete(em, v, transfer.athleteId);
            const approver = can(a, "transfers.approve", transfer.scopePath);
            if (to === "cancelled") {
              if (transfer.requestedBy !== a.userID && !approver)
                throw coded.permissionDenied(
                  "people_only_requester_or_approver",
                  "only the requester or an approver can cancel a transfer",
                );
            } else if (!approver)
              throw coded.permissionDenied(
                "people_your_role_cannot_approve_transfers",
                "your role can't approve transfers",
              );
            const why = checkTransferTransition({ status: transfer.status as TransferStatus }, to);
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            if (to === "rejected" && !req.note?.trim())
              throw coded.invalidArgument(
                "people_say_why_transfer_is_rejected",
                "say why the transfer is rejected",
              );
            const previousStatus = transfer.status;
            transfer.status = to;
            transfer.decidedBy = a.userID as never;
            transfer.decidedByName = await callerName(a);
            transfer.decidedAt = new Date();
            transfer.decisionNote = req.note?.trim() || null;
            if (to === "approved")
              await markSweepDue(em, a.tenantID, new Date(`${transfer.effectiveOn}T00:00:00Z`));
            await em.flush();
            return {
              t: transfer,
              from: previousStatus,
              view: await transferViewOf(em, v, transfer),
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "transfer.decided",
            scopePath: t.scopePath,
            target: { type: "transfer", id: t.id, label: view.toTeam.name, athleteId: t.athleteId },
            changes: [{ field: "status", before: from, after: t.status, class: "public" }],
            reason: t.decisionNote ?? null,
            idempotencyKey: req.idempotencyKey,
          });
          await publishTransferChanged(a.tenantID, t, view);
          return view;
        },
      );
    }),
);

/**
 * Complete an approved transfer whose date has come (inside the caller's transaction): the old
 * enrollment closes, the new one opens (planTransferCompletion), the athlete follows a branch move.
 */
export async function completeTransferIn(
  em: EntityManager,
  t: TransferEntity,
  by: Actor,
): Promise<{ closed: EnrollmentEntity; opened: EnrollmentEntity }> {
  const why = checkTransferCompletion(
    { status: t.status as TransferStatus, effectiveOn: t.effectiveOn },
    today(),
  );
  if (why) throw coded.failedPrecondition("people_failed_precondition", why);
  const from = await enrollmentOr404(em, t.fromEnrollmentId);
  if (from.endedOn)
    throw coded.failedPrecondition(
      "people_enrollment_this_transfer_moves_has",
      "the enrollment this transfer moves has already ended",
    );
  const toTeam = await lockTeam(em, t.toTeamId);
  const onTeam = await activeOnTeam(em, toTeam.id);
  if (onTeam.length >= toTeam.capacity)
    throw coded.failedPrecondition("people_is_full", `${toTeam.name} is full`);
  const plan = planTransferCompletion(
    { id: t.id as never, effectiveOn: t.effectiveOn, carryOver: t.carryOver },
    enrollmentWire(from) as unknown as Enrollment,
    {
      id: toTeam.id as never,
      seasonId: toTeam.seasonId as never,
      sportKey: toTeam.sportKey as never,
    },
    newPublicId("enrollment"),
  );
  const now = new Date();
  from.endedOn = plan.closed.endedOn;
  from.endReason = "transfer";
  from.transferId = t.id as never;
  from.updatedAt = now;
  const athlete = await em.findOne(
    AthleteRow,
    { id: t.athleteId as never },
    { filters: { scope: false } },
  );
  if (!athlete) throw coded.notFound("people_athlete_not_found", "athlete not found");
  const opened = await createEnrollment(
    em,
    athlete.tenantId,
    athlete,
    toTeam,
    {
      squadRole: plan.opened.squadRole,
      jerseyNumber:
        plan.opened.jerseyNumber !== null &&
        onTeam.some((e) => e.jerseyNumber === plan.opened.jerseyNumber)
          ? null
          : plan.opened.jerseyNumber,
      startedOn: plan.opened.startedOn,
      transferId: t.id,
      attributes: { ...plan.opened.attributes },
      attributeSetVersion: plan.opened.attributeSetVersion,
    },
    by,
    true,
  );
  if (t.kind === "branch") {
    athlete.scopeId = toTeam.branchScopeId as never;
    athlete.scopePath = toTeam.branchPath;
    athlete.updatedAt = now;
  }
  t.status = "completed";
  t.completedBy = (by.userId ?? null) as never;
  t.completedAt = now;
  t.toEnrollmentId = opened.id as never;
  await em.flush();
  return { closed: from, opened };
}

export async function afterTransferCompleted(
  tenantId: string,
  a: Caller | null,
  t: TransferEntity,
  r: { closed: EnrollmentEntity; opened: EnrollmentEntity },
  idempotencyKey: string | null,
) {
  await publishEnrollment(tenantId, r.closed, "ended");
  await publishEnrollment(tenantId, r.opened, "started");
  const input = {
    action: "transfer.completed",
    scopePath: t.scopePath,
    target: { type: "transfer", id: t.id, label: null, athleteId: t.athleteId },
    changes: [
      { field: "status", before: "approved", after: "completed", class: "public" },
      { field: "teamId", before: r.closed.teamId, after: r.opened.teamId, class: "public" },
    ],
    idempotencyKey,
  };
  if (a) await recordAudit(a, tenantId, input);
  else await recordSystemAudit(tenantId, "Transfer sweep", input);
}

/** `completeTransfer` — approved + effective date reached. `transfers.approve`. */
export const completeTransfer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/transfers/:transferId/complete",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    transferId: string;
  }): Promise<TransferViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "completeTransfer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { t, r, view } = await withTenant(orm, a, async (em) => {
            const transfer = await transferOr404(em, req.transferId);
            const v = await loadViewer(em, a);
            await visibleAthlete(em, v, transfer.athleteId);
            if (!can(a, "transfers.approve", transfer.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_complete_transfers",
                "your role can't complete transfers",
              );
            const completion = await completeTransferIn(em, transfer, await actorOf(a));
            await markSweepDue(em, a.tenantID);
            return { t: transfer, r: completion, view: await transferViewOf(em, v, transfer) };
          });
          await afterTransferCompleted(a.tenantID, a, t, r, req.idempotencyKey);
          await publishTransferChanged(a.tenantID, t, view);
          return view;
        },
      );
    }),
);
