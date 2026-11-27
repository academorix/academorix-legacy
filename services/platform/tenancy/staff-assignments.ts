import {
  assignmentOn,
  checkFirstAssignment,
  checkStaffTransferRequest,
  checkStaffTransferTransition,
  planStaffTransferCompletion,
  staffTransferDue,
  type StaffAssignment,
  type StaffAssignmentRole,
  type StaffTransfer,
  type TransferStatus,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { loadAcademy, needView, read, type Academy, type Caller, type Idem } from "./console";
import { getOrm } from "./orm";

/*
 * Staff assignments and transfers (row 2.13, M8, gap audit G4, blueprint §9.1). A staff member's
 * branch + role history is effective-dated (`staff_assignments`, closed never deleted); a move is
 * a transfer, requested → approved → completed, like an athlete transfer. Request and decide need
 * `structure.edit` on the TARGET branch; cancelling needs it on either branch (or being the
 * requester). An approved transfer whose date has come completes at once on approval, otherwise
 * the `tenancy-staff-transfer-sweep` cron completes it. Tenant from AuthData; RLS on both tables.
 */

// shortcut: "today" is the UTC calendar date; switch to the academy's timezone once a staff
// transfer near midnight is reported to complete a day early / late.
const today = () => new Date().toISOString().slice(0, 10);

// Plain strings at the boundary: Encore's parser does not accept the domain's branded ids.
export interface StaffAssignmentWire {
  id: string;
  staffId: string;
  branchScopeId: string;
  branchName: string;
  role: StaffAssignmentRole;
  effectiveFrom: string;
  effectiveTo: string | null;
  transferId: string | null;
}
export interface StaffTransferWire {
  id: string;
  staffId: string;
  fromAssignmentId: string;
  fromBranchScopeId: string;
  fromBranchName: string;
  toBranchScopeId: string;
  toBranchName: string;
  role: StaffAssignmentRole;
  effectiveOn: string;
  reason: string;
  status: TransferStatus;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  completedAt: string | null;
}
export interface StaffAssignmentsWire {
  staffId: string;
  /** Newest first. */
  assignments: StaffAssignmentWire[];
  /** Newest first. */
  transfers: StaffTransferWire[];
  current: StaffAssignmentWire | null;
  can: { assign: boolean; requestTransfer: boolean };
}

interface AssignmentRow {
  id: string;
  staff_id: string;
  branch_scope_id: string;
  role: string;
  effective_from: string;
  effective_to: string | null;
  transfer_id: string | null;
}
interface TransferRow {
  id: string;
  staff_id: string;
  from_assignment_id: string;
  from_branch_scope_id: string;
  to_branch_scope_id: string;
  role: string;
  effective_on: string;
  reason: string;
  status: string;
  requested_by: string;
  requested_at: Date | string;
  decided_by: string | null;
  decided_at: Date | string | null;
  decision_note: string | null;
  completed_at: Date | string | null;
}

const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());

const assignmentOf = (r: AssignmentRow): StaffAssignment => ({
  id: toPublicId("staffAssignment", r.id),
  staffId: toPublicId("staff", r.staff_id),
  branchScopeId: toPublicId("scope", r.branch_scope_id),
  role: r.role as StaffAssignmentRole,
  effectiveFrom: r.effective_from,
  effectiveTo: r.effective_to,
  transferId: r.transfer_id ? toPublicId("staffTransfer", r.transfer_id) : null,
});

const transferOf = (r: TransferRow): StaffTransfer => ({
  id: toPublicId("staffTransfer", r.id),
  staffId: toPublicId("staff", r.staff_id),
  fromAssignmentId: toPublicId("staffAssignment", r.from_assignment_id),
  fromBranchScopeId: toPublicId("scope", r.from_branch_scope_id),
  toBranchScopeId: toPublicId("scope", r.to_branch_scope_id),
  role: r.role as StaffAssignmentRole,
  effectiveOn: r.effective_on,
  reason: r.reason,
  status: r.status as TransferStatus,
  requestedBy: toPublicId("user", r.requested_by),
  requestedAt: iso(r.requested_at)!,
  decidedBy: r.decided_by ? toPublicId("user", r.decided_by) : null,
  decidedAt: iso(r.decided_at),
  decisionNote: r.decision_note,
  completedAt: iso(r.completed_at),
});

const A_COLS = `id::text, staff_id::text, branch_scope_id::text, role,
  effective_from::text AS effective_from, effective_to::text AS effective_to, transfer_id::text`;
const T_COLS = `id::text, staff_id::text, from_assignment_id::text, from_branch_scope_id::text,
  to_branch_scope_id::text, role, effective_on::text AS effective_on, reason, status,
  requested_by::text, requested_at, decided_by::text, decided_at, decision_note, completed_at`;

async function history(em: EntityManager, staffId: string) {
  const uuid = fromPublicId("staff", staffId);
  const [as, ts] = await Promise.all([
    em.execute<AssignmentRow[]>(
      `SELECT ${A_COLS} FROM staff_assignments WHERE staff_id = ?::uuid ORDER BY effective_from DESC`,
      [uuid],
    ),
    em.execute<TransferRow[]>(
      `SELECT ${T_COLS} FROM staff_transfers WHERE staff_id = ?::uuid ORDER BY requested_at DESC`,
      [uuid],
    ),
  ]);
  return { assignments: as.map(assignmentOf), transfers: ts.map(transferOf) };
}

function branchOr404(x: Academy, scopeId: string) {
  const b = x.branches.find((z) => z.scopeId === scopeId);
  if (!b) throw coded.notFound("tenancy_branch_not_found", "branch not found");
  return b;
}

/**
 * Authorise before the idempotency helper (C-37): a replay never runs the callback. The caller
 * needs `structure.edit` on the branch; the branch's path is returned so the write can refuse a
 * branch that moved in between (`samePlace`).
 */
async function editableBranch(a: Caller, scopeId: string) {
  const x = await withTenant(await getOrm(), a, (em) => loadAcademy(em, a.tenantID));
  const b = branchOr404(x, scopeId);
  if (!can(a, "structure.edit", b.path))
    throw coded.permissionDenied(
      "tenancy_missing_permission_structure_edit",
      "missing permission structure.edit",
    );
  return b.path;
}

/** Inside the write: the branch is still where it was when the caller was authorised. */
function samePlace(now: string | undefined, held: string | undefined) {
  if (now !== held)
    throw coded.aborted(
      "tenancy_structure_changed_reload",
      "The structure changed. Reload and try again.",
    );
}

function staffOr404(x: Academy, staffId: string) {
  fromPublicId("staff", staffId);
  const s = x.staff.find((z) => z.staffId === staffId && z.status === "active");
  if (!s) throw coded.notFound("tenancy_staff_member_not_found", "staff member not found");
  return s;
}

const branchName = (x: Academy, id: string) =>
  x.branches.find((b) => b.scopeId === id)?.name ?? "Unknown";

async function view(a: Caller, em: EntityManager, x: Academy, staffId: string) {
  const h = await history(em, staffId);
  const assignments = h.assignments.map((r) => ({
    ...r,
    branchName: branchName(x, r.branchScopeId),
  }));
  const current = assignmentOn(assignments, today());
  const canEditAnywhere = x.branches.some((b) => can(a, "structure.edit", b.path));
  return {
    staffId,
    assignments,
    transfers: h.transfers.map((t) => ({
      ...t,
      fromBranchName: branchName(x, t.fromBranchScopeId),
      toBranchName: branchName(x, t.toBranchScopeId),
    })),
    current,
    can: {
      assign: canEditAnywhere && !assignments.some((r) => r.effectiveTo === null),
      requestTransfer: canEditAnywhere && current !== null,
    },
  } satisfies StaffAssignmentsWire;
}

/** Keeps the global sweep schedule at this tenant's earliest approved transfer (or removes it). */
async function reschedule(em: EntityManager, tenantId: string) {
  const uuid = fromPublicId("tenant", tenantId);
  const [r] = await em.execute<{ due: string | null }[]>(
    `SELECT min(effective_on)::text AS due FROM staff_transfers WHERE status = 'approved'`,
  );
  if (r?.due)
    await em.execute(
      `INSERT INTO staff_transfer_schedule (tenant_id, due_on) VALUES (?::uuid, ?::date)
       ON CONFLICT (tenant_id) DO UPDATE SET due_on = EXCLUDED.due_on`,
      [uuid, r.due],
    );
  else await em.execute(`DELETE FROM staff_transfer_schedule WHERE tenant_id = ?::uuid`, [uuid]);
}

/**
 * Completes one approved, due transfer inside the caller's tenant transaction: the source
 * assignment closes the day before, the new one opens. Returns false when not due.
 */
async function completeIn(em: EntityManager, tenantId: string, transferUuid: string) {
  const [row] = await em.execute<TransferRow[]>(
    `SELECT ${T_COLS} FROM staff_transfers WHERE id = ?::uuid FOR UPDATE`,
    [transferUuid],
  );
  if (!row) throw coded.notFound("tenancy_transfer_not_found", "transfer not found");
  const t = transferOf(row);
  if (!staffTransferDue(t, today())) return false;
  const [fromRow] = await em.execute<AssignmentRow[]>(
    `SELECT ${A_COLS} FROM staff_assignments WHERE id = ?::uuid FOR UPDATE`,
    [row.from_assignment_id],
  );
  if (!fromRow || fromRow.effective_to !== null)
    throw coded.failedPrecondition(
      "tenancy_assignment_this_transfer_moves",
      "the assignment this transfer moves from has changed",
    );
  const { closed, opened } = planStaffTransferCompletion(
    t,
    assignmentOf(fromRow),
    newPublicId("staffAssignment"),
  );
  await em.execute(`UPDATE staff_assignments SET effective_to = ?::date WHERE id = ?::uuid`, [
    closed.effectiveTo,
    row.from_assignment_id,
  ]);
  await em.execute(
    `INSERT INTO staff_assignments
       (id, tenant_id, staff_id, branch_scope_id, role, effective_from, effective_to, transfer_id)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?::date, NULL, ?::uuid)`,
    [
      fromPublicId("staffAssignment", opened.id),
      fromPublicId("tenant", tenantId),
      row.staff_id,
      row.to_branch_scope_id,
      opened.role,
      opened.effectiveFrom,
      row.id,
    ],
  );
  await em.execute(
    `UPDATE staff_transfers SET status = 'completed', completed_at = now() WHERE id = ?::uuid`,
    [row.id],
  );
  return true;
}

// --- endpoints ---------------------------------------------------------------------------------

/** `GET /tenancy/staff/:staffId/assignments` — branch history, transfers and the current branch. */
export const staffAssignments = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/staff/:staffId/assignments" },
  async (req: { staffId: string }): Promise<StaffAssignmentsWire> =>
    guard(async () => {
      const a = tenantCaller();
      needView(a);
      return read(a, (em, x) => {
        staffOr404(x, req.staffId);
        return view(a, em, x, req.staffId);
      });
    }),
);

/**
 * `POST /tenancy/staff/:staffId/assignments` — the first branch assignment (structure.edit on
 * that branch). Refused while one is open: later moves are transfers.
 */
export const assignStaff = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/staff/:staffId/assignments" },
  async (
    req: Idem & {
      staffId: string;
      branchScopeId: string;
      role: StaffAssignmentRole;
      effectiveFrom: string;
    },
  ): Promise<StaffAssignmentsWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("scope", req.branchScopeId);
      const held = await editableBranch(a, req.branchScopeId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "assignStaff",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const x = await loadAcademy(em, a.tenantID);
            const s = staffOr404(x, req.staffId);
            const branch = branchOr404(x, req.branchScopeId);
            samePlace(branch.path, held);
            const h = await history(em, req.staffId);
            const why = checkFirstAssignment({
              assignments: h.assignments,
              role: req.role,
              effectiveFrom: req.effectiveFrom,
            });
            if (why) throw coded.failedPrecondition("tenancy_failed_precondition", why);
            await em.execute(
              `INSERT INTO staff_assignments
                 (id, tenant_id, staff_id, branch_scope_id, role, effective_from, created_by)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?::date, ?::uuid)`,
              [
                fromPublicId("staffAssignment", newPublicId("staffAssignment")),
                fromPublicId("tenant", a.tenantID),
                fromPublicId("staff", req.staffId),
                fromPublicId("scope", req.branchScopeId),
                req.role,
                req.effectiveFrom,
                fromPublicId("user", a.userID),
              ],
            );
            return { s, branch, v: await view(a, em, x, req.staffId) };
          });
          await recordAudit(a, a.tenantID, {
            action: "staff.assigned",
            scopePath: out.branch.path,
            target: { type: "staff", id: req.staffId, label: out.s.name },
            changes: [
              { field: "branch", after: out.branch.name, class: "public" },
              { field: "role", after: req.role, class: "public" },
              { field: "effectiveFrom", after: req.effectiveFrom, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out.v;
        },
      );
    }),
);

/** `POST /tenancy/staff/:staffId/transfers` — request a move to another branch (structure.edit there). */
export const requestStaffTransfer = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/staff/:staffId/transfers" },
  async (
    req: Idem & {
      staffId: string;
      toBranchScopeId: string;
      role: StaffAssignmentRole;
      effectiveOn: string;
      reason: string;
    },
  ): Promise<StaffAssignmentsWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("scope", req.toBranchScopeId);
      const held = await editableBranch(a, req.toBranchScopeId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "requestStaffTransfer",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const x = await loadAcademy(em, a.tenantID);
            const s = staffOr404(x, req.staffId);
            const to = branchOr404(x, req.toBranchScopeId);
            samePlace(to.path, held);
            const h = await history(em, req.staffId);
            const current = assignmentOn(h.assignments, today());
            const why = checkStaffTransferRequest({
              current,
              toBranchScopeId: req.toBranchScopeId,
              role: req.role,
              transfers: h.transfers,
              effectiveOn: req.effectiveOn,
              today: today(),
              reason: req.reason,
            });
            if (why) throw coded.failedPrecondition("tenancy_failed_precondition", why);
            const id = newPublicId("staffTransfer");
            await em.execute(
              `INSERT INTO staff_transfers
                 (id, tenant_id, staff_id, from_assignment_id, from_branch_scope_id,
                  to_branch_scope_id, role, effective_on, reason, status, requested_by, requested_at)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?::date, ?,
                       'requested', ?::uuid, now())`,
              [
                fromPublicId("staffTransfer", id),
                fromPublicId("tenant", a.tenantID),
                fromPublicId("staff", req.staffId),
                fromPublicId("staffAssignment", current!.id),
                fromPublicId("scope", current!.branchScopeId),
                fromPublicId("scope", req.toBranchScopeId),
                req.role,
                req.effectiveOn,
                req.reason.trim(),
                fromPublicId("user", a.userID),
              ],
            );
            return { id, s, to, v: await view(a, em, x, req.staffId) };
          });
          await recordAudit(a, a.tenantID, {
            action: "staff_transfer.requested",
            scopePath: out.to.path,
            target: { type: "staff", id: req.staffId, label: out.s.name },
            changes: [
              { field: "toBranch", after: out.to.name, class: "public" },
              { field: "effectiveOn", after: req.effectiveOn, class: "public" },
            ],
            reason: req.reason.trim(),
            idempotencyKey: req.idempotencyKey,
          });
          return out.v;
        },
      );
    }),
);

type Decision = "approve" | "reject" | "cancel";
const DECISION_STATUS: Record<Decision, TransferStatus> = {
  approve: "approved",
  reject: "rejected",
  cancel: "cancelled",
};

/**
 * `PUT /tenancy/staff-transfers/:transferId/decision` — approve / reject (structure.edit on the
 * target branch; rejecting needs a note) or cancel (the requester, or structure.edit on either
 * branch). A repeat of the same decision is a no-op. Approving a transfer that is already due
 * completes it in the same transaction.
 */
export const decideStaffTransfer = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/staff-transfers/:transferId/decision",
  },
  async (
    req: Idem & { transferId: string; decision: Decision; note?: string | null },
  ): Promise<StaffAssignmentsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(req.decision in DECISION_STATUS))
        throw coded.invalidArgument(
          "tenancy_decision_is_approve_reject_or_cancel",
          "decision is approve, reject or cancel",
        );
      const transferUuid = fromPublicId("staffTransfer", req.transferId);
      const note = req.note?.trim() || null;
      if (note && note.length > 500)
        throw coded.invalidArgument(
          "tenancy_keep_note_under_500_characters",
          "keep the note under 500 characters",
        );
      // Authorise before the helper (C-37): a replay never runs the callback. Cancel: the
      // requester or `structure.edit` on either branch; approve / reject: on the destination.
      const branchesOf = (x: Academy, t: StaffTransfer) => ({
        to: x.branches.find((b) => b.scopeId === t.toBranchScopeId),
        from: x.branches.find((b) => b.scopeId === t.fromBranchScopeId),
      });
      const held = await withTenant(await getOrm(), a, async (em) => {
        const x = await loadAcademy(em, a.tenantID);
        const [row] = await em.execute<TransferRow[]>(
          `SELECT ${T_COLS} FROM staff_transfers WHERE id = ?::uuid`,
          [transferUuid],
        );
        if (!row) throw coded.notFound("tenancy_transfer_not_found", "transfer not found");
        const t = transferOf(row);
        const { to, from } = branchesOf(x, t);
        const allowed =
          req.decision === "cancel"
            ? t.requestedBy === a.userID ||
              [to, from].some((b) => b && can(a, "structure.edit", b.path))
            : !!to && can(a, "structure.edit", to.path);
        if (!allowed)
          throw coded.permissionDenied(
            "tenancy_missing_permission_structure_edit",
            "missing permission structure.edit",
          );
        return { to: to?.path, from: from?.path };
      });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "decideStaffTransfer",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const x = await loadAcademy(em, a.tenantID);
            const [row] = await em.execute<TransferRow[]>(
              `SELECT ${T_COLS} FROM staff_transfers WHERE id = ?::uuid FOR UPDATE`,
              [transferUuid],
            );
            // idem-sweep: checked. Authorised above; the not-found is the transfer's existence.
            if (!row) throw coded.notFound("tenancy_transfer_not_found", "transfer not found");
            const t = transferOf(row);
            const s = x.staff.find((z) => z.staffId === t.staffId);
            const { to, from } = branchesOf(x, t);
            samePlace(to?.path, held.to);
            samePlace(from?.path, held.from);
            const target = DECISION_STATUS[req.decision];
            const base = { t, s, scopePath: to?.path ?? x.root.path };
            if (t.status === target)
              return {
                ...base,
                changed: false,
                completed: false,
                v: await view(a, em, x, t.staffId),
              };
            const why = checkStaffTransferTransition(t, target);
            if (why) throw coded.failedPrecondition("tenancy_failed_precondition", why);
            if (req.decision === "reject" && !note)
              throw coded.invalidArgument(
                "tenancy_say_why_transfer_is_rejected",
                "say why the transfer is rejected",
              );
            if (req.decision === "approve" && !to)
              throw coded.failedPrecondition(
                "tenancy_target_branch_is_archived",
                "the target branch is archived",
              );
            await em.execute(
              `UPDATE staff_transfers
                  SET status = ?, decided_by = ?::uuid, decided_at = now(), decision_note = ?
                WHERE id = ?::uuid`,
              [target, fromPublicId("user", a.userID), note, transferUuid],
            );
            const completed =
              req.decision === "approve" && (await completeIn(em, a.tenantID, transferUuid));
            await reschedule(em, a.tenantID);
            return { ...base, changed: true, completed, v: await view(a, em, x, t.staffId) };
          });
          const status = out.completed ? "completed" : DECISION_STATUS[req.decision];
          if (out.changed)
            await recordAudit(a, a.tenantID, {
              action: `staff_transfer.${status}`,
              scopePath: out.scopePath,
              target: { type: "staff", id: out.t.staffId, label: out.s?.name ?? null },
              changes: [{ field: "status", before: out.t.status, after: status, class: "public" }],
              reason: note,
              idempotencyKey: req.idempotencyKey,
            });
          return out.v;
        },
      );
    }),
);

export interface StaffTransferInboxItemWire extends StaffTransferWire {
  staffName: string;
  /** The caller may approve or reject it (structure.edit on the target branch). */
  canDecide: boolean;
  /** The caller may cancel it (the requester, or structure.edit on either branch). */
  canCancel: boolean;
}
export interface StaffTransferInboxWire {
  /** Waiting for a decision, oldest request first. */
  requested: StaffTransferInboxItemWire[];
  /** Approved and waiting for their date, soonest first. */
  approved: StaffTransferInboxItemWire[];
}

/**
 * `GET /tenancy/staff-transfers/inbox` — the academy's staff transfer approvals inbox (row 2.13):
 * open requests and approved moves waiting for their date, narrowed to transfers that touch a
 * branch the caller holds `structure.edit` on (or that they requested). Staff who left and
 * archived target branches still show, so a stale request can be cancelled.
 */
export const staffTransferInbox = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/staff-transfers/inbox" },
  async (): Promise<StaffTransferInboxWire> =>
    guard(async () => {
      const a = tenantCaller();
      needView(a);
      return read(a, async (em, x) => {
        const rows = await em.execute<TransferRow[]>(
          `SELECT ${T_COLS} FROM staff_transfers
            WHERE status IN ('requested', 'approved')
            ORDER BY effective_on ASC, requested_at ASC
            LIMIT 500`,
        );
        const edits = (scopeId: string) => {
          const b = x.branches.find((z) => z.scopeId === scopeId);
          return !!b && can(a, "structure.edit", b.path);
        };
        const out: StaffTransferInboxWire = { requested: [], approved: [] };
        for (const r of rows) {
          const t = transferOf(r);
          const canDecide = edits(t.toBranchScopeId);
          const canCancel = t.requestedBy === a.userID || canDecide || edits(t.fromBranchScopeId);
          if (!canCancel) continue;
          const item: StaffTransferInboxItemWire = {
            ...t,
            fromBranchName: branchName(x, t.fromBranchScopeId),
            toBranchName: branchName(x, t.toBranchScopeId),
            staffName: x.staff.find((z) => z.staffId === t.staffId)?.name ?? "Unknown",
            canDecide: canDecide && t.status === "requested",
            canCancel,
          };
          (t.status === "requested" ? out.requested : out.approved).push(item);
        }
        out.requested.sort((p, q) => p.requestedAt.localeCompare(q.requestedAt));
        return out;
      });
    }),
);

/** Internal (cron): completes approved staff transfers whose date has come, tenant by tenant. */
export const staffTransferSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/staff-transfers/sweep" },
  async (): Promise<{ tenants: number; completed: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const due = await withGlobal(orm, (em) =>
        em.execute<{ tenant_id: string }[]>(
          `SELECT tenant_id::text FROM staff_transfer_schedule WHERE due_on <= ?::date LIMIT 100`,
          [today()],
        ),
      );
      const out = { tenants: 0, completed: 0 };
      for (const { tenant_id } of due) {
        const tenantId = toPublicId("tenant", tenant_id);
        try {
          const ids = await withTenant(orm, { tenantID: tenantId }, (em) =>
            em.execute<{ id: string }[]>(
              `SELECT id::text FROM staff_transfers WHERE status = 'approved' AND effective_on <= ?::date`,
              [today()],
            ),
          );
          for (const { id } of ids) {
            try {
              if (
                await withTenant(orm, { tenantID: tenantId }, (em) => completeIn(em, tenantId, id))
              )
                out.completed++;
            } catch (e) {
              warn("staff transfer auto-complete skipped", {
                transferId: toPublicId("staffTransfer", id),
                reason: e instanceof Error ? e.message : String(e),
              });
            }
          }
          await withTenant(orm, { tenantID: tenantId }, (em) => reschedule(em, tenantId));
          out.tenants++;
        } catch (e) {
          error("staff transfer sweep failed for a tenant", {
            tenantId,
            reason: e instanceof Error ? e.message : String(e),
          });
        }
      }
      return out;
    }),
);
