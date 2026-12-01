import { newPublicId, withTenant } from "@academorix/db";
import { localDateOf, parseIsoDate } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { iam } from "~encore/clients";

import { can, ownNodeOf, tenantCaller } from "../../../../../../platform/service-kit/authz";
import type {
  WorkforceTaskState,
  WorkforceTaskWire,
} from "../../../../../../platform/service-kit/contracts/workforce";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "./audit-publish.function";
import {
  assertModuleOn,
  assertStaffWrite,
  assertTaskWrite,
  assertVenueWrite,
  auditScopePath,
  checkId,
  inReach,
  limitOf,
  loadVenueReach,
  managerCaller,
  pageOf,
  readCursor,
  readerCaller,
  taskWriteAllowed,
  type Caller,
  type Page,
  type VenueReach,
} from "./authz.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AssignmentRow,
  ShiftRow,
  TaskRow,
  type TaskEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import {
  cleanTitle,
  isTaskFor,
  resolveDueOn,
  taskTransition,
  TASK_STATES,
  TASKS_PER_SHIFT_MAX,
  type TaskAction,
} from "./rules-tasks";
import { readAcademy } from "./venues.function";
import { taskWire } from "../services/wire.service";

/*
 * Duty tasks (ACA-1339, the workforce contract's `WorkforceTaskWire`, version 1): a checklist item on
 * a shift ("open the store", "set out the cones") or for one staff member on a day. Tenant and caller
 * come from AuthData only. Every endpoint refuses while the `workforce` module is off. Writes take an
 * Idempotency-Key and are authorised before `idempotent()`.
 *
 *   POST  /workforce/tasks               create a task on a shift and / or for a person (manage)
 *   GET   /workforce/tasks               list: view / manage see every task (venue reach), self its own
 *   PATCH /workforce/tasks/:id           change an open task's title or person (manage)
 *   POST  /workforce/tasks/:id/done      tick a task (its person, or a manager)
 *   POST  /workforce/tasks/:id/reopen    untick a done task (its person, or a manager)
 *   POST  /workforce/tasks/:id/cancel    withdraw an open task (manage)
 *
 * Whose a task is (`rules-tasks.ts` `isTaskFor`): the person it names, or with nobody named whoever has
 * a live assignment on its shift now. Someone else's task is `workforce_task_not_found`, never
 * permission_denied. Venue reach (`authz.ts`) narrows what a manager SEES. A manager's write checks the
 * task's own node (ACA-2649, CTO 28 Nov), whatever `branchManagersSeeAll` says: a shift task is the
 * shift venue's, a task with no shift is its staff member's branch (`assertTaskWrite`); outside the
 * caller's grant the task (or shift, or person) is not found. Cancelling a shift cancels its open
 * tasks (`api-shifts.ts`). Audit carries ids, dates and states, never the title.
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const LOCK = { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true } as const;
const Q_STATE: ReadonlySet<string> = new Set(TASK_STATES);

const taskNotFound = () => coded.notFound("workforce_task_not_found", "task not found");
const shiftNotFound = () => coded.notFound("workforce_shift_not_found", "shift not found");
const staffNotFound = () => coded.notFound("workforce_staff_not_found", "staff member not found");
const closed = () =>
  coded.failedPrecondition("workforce_task_closed", "that task can't change any more");
const denied = (permission: string) =>
  coded.permissionDenied("workforce_missing_permission", `missing permission ${permission}`);

/** The shifts a person has a live (not released) assignment on, among `shiftIds` when given. */
async function liveShiftsOf(
  em: Em,
  staffId: string,
  shiftIds?: readonly string[],
): Promise<Set<string>> {
  if (shiftIds && shiftIds.length === 0) return new Set();
  const rows = await em.find(AssignmentRow, {
    staffId: staffId as never,
    status: { $ne: "released" },
    ...(shiftIds ? { shiftId: { $in: shiftIds as never[] } } : {}),
  });
  return new Set(rows.map((r) => r.shiftId as string));
}

/** The venue of each shift named (cancelled ones too). */
async function venuesOf(em: Em, shiftIds: readonly string[]): Promise<Map<string, string>> {
  if (shiftIds.length === 0) return new Map();
  const rows = await em.find(ShiftRow, { id: { $in: shiftIds as never[] } });
  return new Map(rows.map((r) => [r.id as string, r.venueId as string]));
}

/** Only someone who holds a staff role in this academy now can be given a task. */
async function assertActiveStaff(staffId: string): Promise<void> {
  if (!(await iam.activeStaff({ userIds: [staffId] })).userIds.includes(staffId))
    throw staffNotFound();
}

/** Today's local date in the academy's zone. */
const todayIn = (timeZone: string): string => localDateOf(new Date(), timeZone);

// --- create ---------------------------------------------------------------------------------------

interface CreateTaskRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The shift it belongs to (`wsh_…`); omit for a task given to a person directly. */
  shiftId?: string | null;
  /** Who it is for (`usr_…`); omit on a shift task for whoever is on the shift. */
  staffId?: string | null;
  /** The academy's own words, 1 to 120 characters on one line. Never a child's name. */
  title: string;
  /** The local date it is due (YYYY-MM-DD): required with no shift; on a shift it is the shift's start date. */
  dueOn?: string | null;
}

export const createTask = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/tasks" },
  async (req: CreateTaskRequest): Promise<WorkforceTaskWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      const shiftId = req.shiftId ? checkId("workforceShift", req.shiftId) : null;
      const staffId = req.staffId ? checkId("user", req.staffId) : null;
      if (!shiftId && !staffId)
        throw coded.invalidArgument(
          "workforce_task_target_required",
          "a task needs a shift, a person or both",
        );
      const title = cleanTitle(req.title);
      if (staffId) await assertActiveStaff(staffId);
      // The record's own node (ACA-2649): a task with no shift is the staff member's, whose branch
      // the caller must manage; a shift task is the shift venue's (checked on the locked shift).
      if (!shiftId && staffId)
        await assertStaffWrite(a, "workforce.manage", staffId, staffNotFound);
      const { timeZone, venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createTask",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            let shiftStartsAt: Date | null = null;
            if (shiftId) {
              // Locked: two creates on one shift can't both pass the cap.
              const shift = await em.findOne(ShiftRow, { id: shiftId as never }, LOCK);
              if (!shift) throw shiftNotFound();
              assertVenueWrite(a, "workforce.manage", venues, String(shift.venueId), shiftNotFound);
              if (shift.status === "cancelled")
                throw coded.failedPrecondition(
                  "workforce_shift_cancelled",
                  "that shift was cancelled",
                );
              if (shift.endsAt.getTime() <= now.getTime())
                throw coded.failedPrecondition(
                  "workforce_shift_in_past",
                  "that shift has already ended",
                );
              const held = await em.count(TaskRow, {
                shiftId: shiftId as never,
                state: { $ne: "cancelled" },
              });
              if (held >= TASKS_PER_SHIFT_MAX)
                throw coded.invalidArgument(
                  "workforce_invalid_argument",
                  `a shift holds at most ${TASKS_PER_SHIFT_MAX} tasks`,
                );
              shiftStartsAt = shift.startsAt;
            }
            const dueOn = resolveDueOn({
              shiftStartsAt,
              dueOn: req.dueOn,
              timeZone,
              today: todayIn(timeZone),
            });
            const row = em.create(TaskRow, {
              id: newPublicId("workforceTask") as never,
              tenantId: a.tenantID as never,
              shiftId: shiftId as never,
              staffId: staffId as never,
              title,
              dueOn,
              state: "open",
              doneBy: null,
              doneAt: null,
              createdBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return taskWire(row);
          });
          await recordAudit(a, a.tenantID, {
            action: "workforce_task.created",
            scopePath: auditScopePath(a),
            target: { type: "workforce_task", id: out.id },
            changes: [
              { field: "shiftId", after: out.shiftId, class: "internal" },
              { field: "staffId", after: out.staffId, class: "internal" },
              { field: "dueOn", after: out.dueOn, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- list -----------------------------------------------------------------------------------------

interface ListTasksRequest {
  /**
   * Only the caller's own tasks (named for them, or on a shift they are on with nobody named). Always
   * so for a caller with `workforce.self` alone.
   */
  mine?: Query<boolean>;
  /** Tasks of one shift (`wsh_…`). */
  shiftId?: Query<string>;
  /** Tasks named for one person (`usr_…`); view / manage only, not with `mine`. */
  staffId?: Query<string>;
  /** Due on or after this local date (YYYY-MM-DD). */
  from?: Query<string>;
  /** Due on or before this local date (YYYY-MM-DD). */
  to?: Query<string>;
  /** open | done | cancelled */
  state?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listTasks = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/tasks" },
  async (req: ListTasksRequest): Promise<Page<WorkforceTaskWire>> =>
    guard(async () => {
      const { a, staffId: self, all } = readerCaller();
      await assertModuleOn(a);
      const mine = !all || req.mine === true;
      if (req.shiftId) checkId("workforceShift", req.shiftId);
      if (req.staffId) {
        checkId("user", req.staffId);
        if (!all && req.staffId !== self) throw denied("workforce.view");
        if (mine && req.staffId !== self)
          throw coded.invalidArgument(
            "workforce_invalid_argument",
            "staffId and mine can't name two people",
          );
      }
      const from = req.from ? parseIsoDate(req.from, "from") : null;
      const to = req.to ? parseIsoDate(req.to, "to") : null;
      if (req.state && !Q_STATE.has(req.state))
        throw coded.invalidArgument("workforce_invalid_argument", "unknown state");
      const cursor = readCursor(req.cursor, "workforceTask");
      const limit = limitOf(req.limit);
      const reach: VenueReach = mine
        ? null
        : await loadVenueReach(a, ["workforce.view", "workforce.manage"]);
      return withTenant(await getOrm(), a, async (em) => {
        let who: object = {};
        if (mine) {
          const on = [...(await liveShiftsOf(em, self))];
          who = {
            $or: [
              { staffId: self as never },
              ...(on.length ? [{ staffId: null, shiftId: { $in: on as never[] } }] : []),
            ],
          };
        } else if (req.staffId) who = { staffId: req.staffId as never };
        const due =
          from || to
            ? { dueOn: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } }
            : {};
        const after = cursor
          ? (() => {
              const d = cursor.at.toISOString().slice(0, 10);
              return {
                $or: [{ dueOn: { $gt: d } }, { dueOn: d, id: { $gt: cursor.id as never } }],
              };
            })()
          : {};
        const rows = await em.find(
          TaskRow,
          {
            $and: [
              who,
              due,
              after,
              req.shiftId ? { shiftId: req.shiftId as never } : {},
              req.state ? { state: req.state as WorkforceTaskState } : {},
            ],
          } as never,
          { orderBy: [{ dueOn: "asc" }, { id: "asc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({
          at: new Date(`${r.dueOn}T00:00:00Z`),
          id: r.id as string,
        }));
        // A narrowed reach drops shift tasks of venues out of reach (the cursor still moves past them).
        let kept = page.rows;
        if (reach !== null) {
          const venues = await venuesOf(em, [
            ...new Set(kept.flatMap((r) => (r.shiftId ? [r.shiftId as string] : []))),
          ]);
          kept = kept.filter(
            (r) => r.shiftId === null || inReach(reach, venues.get(r.shiftId as string) ?? null),
          );
        }
        return { items: kept.map(taskWire), nextCursor: page.nextCursor };
      });
    }),
);

// --- update ---------------------------------------------------------------------------------------

interface UpdateTaskRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** A new title (1 to 120 characters on one line). */
  title?: string;
  /** A new person (`usr_…`); null on a shift task = whoever is on the shift. Omit to keep. */
  staffId?: string | null;
}

export const updateTask = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/workforce/tasks/:id" },
  async (req: UpdateTaskRequest): Promise<WorkforceTaskWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceTask", req.id);
      const title = req.title === undefined ? undefined : cleanTitle(req.title);
      const staffId =
        req.staffId === undefined ? undefined : req.staffId ? checkId("user", req.staffId) : null;
      if (title === undefined && staffId === undefined)
        throw coded.invalidArgument("workforce_invalid_argument", "nothing to change");
      if (staffId) await assertActiveStaff(staffId);
      const { venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `updateTask:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const done = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(TaskRow, { id: req.id as never }, LOCK);
            if (!row) throw taskNotFound();
            // The task's own node (ACA-2649), and a person given a task with no shift is someone
            // whose branch the caller manages too.
            await assertTaskWrite(
              a,
              "workforce.manage",
              venues,
              await taskNode(em, row),
              taskNotFound,
            );
            if (row.state !== "open") throw closed();
            const fields: string[] = [];
            if (title !== undefined && title !== row.title) {
              row.title = title;
              fields.push("title");
            }
            if (staffId !== undefined && staffId !== ((row.staffId as string | null) ?? null)) {
              if (staffId === null && row.shiftId === null)
                throw coded.invalidArgument(
                  "workforce_task_target_required",
                  "a task with no shift needs a person",
                );
              if (staffId !== null && row.shiftId === null)
                await assertStaffWrite(a, "workforce.manage", staffId, staffNotFound);
              row.staffId = staffId as never;
              fields.push("staffId");
            }
            if (fields.length) {
              row.updatedAt = now;
              await em.flush();
            }
            return { fields, wire: taskWire(row) };
          });
          if (done.fields.length)
            await recordAudit(a, a.tenantID, {
              action: "workforce_task.updated",
              scopePath: auditScopePath(a),
              target: { type: "workforce_task", id: req.id },
              // The title's words stay out of the audit: only that it changed.
              changes: done.fields.map((f) =>
                f === "staffId"
                  ? { field: "staffId", after: done.wire.staffId, class: "internal" as const }
                  : { field: "titleChanged", after: true, class: "internal" as const },
              ),
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);

/** Where a task sits (`assertTaskWrite`): its shift's venue, or its staff member with no shift. */
async function taskNode(
  em: Em,
  row: TaskEntity,
): Promise<{ shiftVenueId: string | null; staffId: string | null }> {
  const shiftId = (row.shiftId as string | null) ?? null;
  const staffId = (row.staffId as string | null) ?? null;
  if (shiftId === null) return { shiftVenueId: null, staffId };
  // A shift that is gone leaves an unknown venue: assertVenueWrite answers not found.
  return { shiftVenueId: (await venuesOf(em, [shiftId])).get(shiftId) ?? "", staffId };
}

// --- done / reopen / cancel -------------------------------------------------------------------------

const ACTIONS: Record<TaskAction, { audit: string; op: string }> = {
  done: { audit: "workforce_task.completed", op: "taskDone" },
  reopen: { audit: "workforce_task.reopened", op: "taskReopen" },
  cancel: { audit: "workforce_task.cancelled", op: "taskCancel" },
};

/**
 * One state change. `done` and `reopen`: the task's person (`workforce.self` on their own node) or a
 * manager holding `workforce.manage` on the task's own node (ACA-2649: its shift's venue, or with no
 * shift its staff member's branch); `cancel`: such a manager only. A task the caller may not act on
 * is not found.
 */
async function act(
  action: TaskAction,
  req: { id: string; idempotencyKey: string },
): Promise<WorkforceTaskWire> {
  const a: Caller = tenantCaller() as Caller;
  // Held somewhere: only which door is worth trying; the task's own node decides below.
  const manage = can(a, "workforce.manage", null);
  if (action === "cancel" && !manage) throw denied("workforce.manage");
  const self = action !== "cancel" && can(a, "workforce.self", ownNodeOf(a, "workforce.self"));
  if (!manage && !self) throw denied("workforce.self");
  await assertModuleOn(a);
  checkId("workforceTask", req.id);
  const venues = manage ? (await readAcademy()).venues : null;
  return idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: `${ACTIONS[action].op}:${req.id}`,
      key: req.idempotencyKey,
    },
    async () => {
      const now = new Date();
      const done = await withTenant(await getOrm(), a, async (em) => {
        const row = await em.findOne(TaskRow, { id: req.id as never }, LOCK);
        if (!row) throw taskNotFound();
        const shiftId = (row.shiftId as string | null) ?? null;
        let allowed = false;
        if (venues)
          allowed = await taskWriteAllowed(a, "workforce.manage", venues, await taskNode(em, row));
        if (!allowed && self)
          allowed = isTaskFor(
            { staffId: (row.staffId as string | null) ?? null, shiftId },
            a.userID,
            await liveShiftsOf(em, a.userID, shiftId ? [shiftId] : []),
          );
        if (!allowed) throw taskNotFound();
        const next = taskTransition(row.state as WorkforceTaskState, action);
        if (next === "closed") throw closed();
        if (!next.changed) return { changed: false, wire: taskWire(row) };
        row.state = next.state;
        row.doneBy = (next.state === "done" ? a.userID : null) as never;
        row.doneAt = next.state === "done" ? now : null;
        row.updatedAt = now;
        await em.flush();
        return { changed: true, wire: taskWire(row) };
      });
      if (done.changed)
        await recordAudit(a, a.tenantID, {
          action: ACTIONS[action].audit,
          scopePath: auditScopePath(a),
          target: { type: "workforce_task", id: req.id },
          changes: [
            { field: "state", after: done.wire.state, class: "internal" },
            { field: "shiftId", after: done.wire.shiftId, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
      return done.wire;
    },
  );
}

interface TaskActionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export const completeTask = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/tasks/:id/done" },
  async (req: TaskActionRequest): Promise<WorkforceTaskWire> => guard(() => act("done", req)),
);

export const reopenTask = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/tasks/:id/reopen",
  },
  async (req: TaskActionRequest): Promise<WorkforceTaskWire> => guard(() => act("reopen", req)),
);

export const cancelTask = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/tasks/:id/cancel",
  },
  async (req: TaskActionRequest): Promise<WorkforceTaskWire> => guard(() => act("cancel", req)),
);
