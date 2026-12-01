import { newPublicId, withTenant } from "@academorix/db";
import { localDateOf } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";

import type { WorkforceTaskWire } from "../../../../../../platform/service-kit/contracts/workforce";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "./audit-publish.function";
import {
  assertModuleOn,
  assertVenueReach,
  assertVenueWrite,
  auditScopePath,
  checkId,
  inReach,
  limitOf,
  loadVenueReach,
  managerCaller,
  pageOf,
  readCursor,
  type Page,
} from "./authz.function";
import { idempotencyStore } from "../../../infra/cache";
import { ShiftRow, TaskRow, TaskTemplateRow } from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { isUniqueViolation } from "./rules-swaps.function";
import { TASKS_PER_SHIFT_MAX } from "./rules-tasks";
import {
  checkKindVenue,
  checklistOf,
  cleanItems,
  cleanTemplateKind,
  cleanTemplateName,
  fitsShift,
  TASK_TEMPLATE_KINDS,
  type TaskTemplateKind,
} from "./rules-task-templates";
import { readAcademy } from "./venues.function";
import { taskTemplateWire, taskWire, type TaskTemplateWire } from "../services/wire.service";

/*
 * Task templates and opening / closing checklists (ACA-937, R1-113). A template is a named, ordered
 * list of task lines the academy reuses: kind `tasks` (any duty tasks), or `opening` / `closing` (a
 * venue's checklist for the first or last shift of the day). Applying one to a shift writes one duty
 * task per line on that shift, for whoever is on it (`api-tasks.ts` then ticks them as any task).
 * Tenant and caller come from AuthData only; every endpoint refuses while the module is off; writes
 * take an Idempotency-Key and are authorised before `idempotent()`.
 *
 *   POST  /workforce/task-templates               create (manage)
 *   GET   /workforce/task-templates               list (view / manage; a venue's template by venue reach)
 *   PATCH /workforce/task-templates/:id           change name, lines or venue (manage)
 *   POST  /workforce/task-templates/:id/archive   retire it; its tasks stay (manage)
 *   POST  /workforce/task-templates/:id/apply     write its lines as tasks on one shift (manage)
 *
 * A template of a venue outside the caller's reach is `workforce_task_template_not_found`, never
 * permission_denied. Writes check the record's own node (ACA-2649, CTO 28 Nov), whatever
 * `branchManagersSeeAll` says: a venue's template is the venue's, a template with no venue is the
 * academy's (its root), and applying one writes on the shift, so the shift venue's node decides. The lines and the name are the academy's words: they never reach the audit log,
 * which records ids, the kind, the line count and the venue.
 */

const LOCK = { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true } as const;
const Q_KIND: ReadonlySet<string> = new Set(TASK_TEMPLATE_KINDS);

const templateNotFound = () =>
  coded.notFound("workforce_task_template_not_found", "task template not found");
const shiftNotFound = () => coded.notFound("workforce_shift_not_found", "shift not found");
const archived = () =>
  coded.failedPrecondition("workforce_task_template_archived", "that template was archived");

// --- create -----------------------------------------------------------------------------------------

interface CreateTaskTemplateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The academy's own name for it, 1 to 80 characters ("Saturday opening"). */
  name: string;
  /** tasks | opening | closing */
  kind: TaskTemplateKind;
  /** The venue (`res_…`): required for an opening or closing checklist, optional otherwise. */
  venueId?: string | null;
  /** 1 to 30 lines, each a task title of 1 to 120 characters, in order. Never a child's name. */
  items: string[];
}

export const createTaskTemplate = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/task-templates" },
  async (req: CreateTaskTemplateRequest): Promise<TaskTemplateWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      const name = cleanTemplateName(req.name);
      const kind = cleanTemplateKind(req.kind);
      const venueId = req.venueId ? checkId("resource", req.venueId) : null;
      checkKindVenue(kind, venueId);
      const items = cleanItems(req.items);
      // The record's own node (ACA-2649): the venue's, or the academy root for a template with none.
      assertVenueWrite(a, "workforce.manage", (await readAcademy()).venues, venueId, () =>
        coded.notFound("workforce_venue_not_found", "venue not found"),
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createTaskTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(TaskTemplateRow, {
              id: newPublicId("workforceTaskTemplate") as never,
              tenantId: a.tenantID as never,
              name,
              kind,
              venueId: venueId as never,
              items,
              archivedAt: null,
              createdBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              version: 1,
            });
            await em.flush();
            return taskTemplateWire(row);
          });
          await recordAudit(a, a.tenantID, {
            action: "workforce_task_template.created",
            scopePath: auditScopePath(a),
            target: { type: "workforce_task_template", id: out.id },
            changes: [
              { field: "kind", after: out.kind, class: "internal" },
              { field: "venueId", after: out.venueId, class: "internal" },
              { field: "lines", after: out.items.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- list -------------------------------------------------------------------------------------------

interface ListTaskTemplatesRequest {
  /** tasks | opening | closing */
  kind?: Query<string>;
  /** Templates of one venue (`res_…`); those with no venue are left out. */
  venueId?: Query<string>;
  /** Include archived templates (default false). */
  archived?: Query<boolean>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listTaskTemplates = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/task-templates" },
  async (req: ListTaskTemplatesRequest): Promise<Page<TaskTemplateWire>> =>
    guard(async () => {
      const a = managerCaller(false);
      await assertModuleOn(a);
      if (req.kind && !Q_KIND.has(req.kind))
        throw coded.invalidArgument("workforce_invalid_argument", "unknown kind");
      if (req.venueId) checkId("resource", req.venueId);
      const cursor = readCursor(req.cursor, "workforceTaskTemplate");
      const limit = limitOf(req.limit);
      const reach = await loadVenueReach(a, ["workforce.view", "workforce.manage"]);
      return withTenant(await getOrm(), a, async (em) => {
        const after = cursor
          ? {
              $or: [
                { createdAt: { $lt: cursor.at } },
                { createdAt: cursor.at, id: { $lt: cursor.id as never } },
              ],
            }
          : {};
        const rows = await em.find(
          TaskTemplateRow,
          {
            $and: [
              after,
              req.kind ? { kind: req.kind } : {},
              req.venueId ? { venueId: req.venueId as never } : {},
              req.archived === true ? {} : { archivedAt: null },
            ],
          } as never,
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id as string }));
        const kept = page.rows.filter((r) =>
          r.venueId === null ? true : inReach(reach, r.venueId as string),
        );
        return { items: kept.map(taskTemplateWire), nextCursor: page.nextCursor };
      });
    }),
);

// --- update -----------------------------------------------------------------------------------------

interface UpdateTaskTemplateRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  name?: string;
  /** A new venue (`res_…`); null clears it on a plain task set. Omit to keep. */
  venueId?: string | null;
  /** The new lines, in order (replaces them all). Tasks already applied keep their words. */
  items?: string[];
}

export const updateTaskTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/workforce/task-templates/:id",
  },
  async (req: UpdateTaskTemplateRequest): Promise<TaskTemplateWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceTaskTemplate", req.id);
      const name = req.name === undefined ? undefined : cleanTemplateName(req.name);
      const items = req.items === undefined ? undefined : cleanItems(req.items);
      const venueId =
        req.venueId === undefined
          ? undefined
          : req.venueId
            ? checkId("resource", req.venueId)
            : null;
      if (name === undefined && items === undefined && venueId === undefined)
        throw coded.invalidArgument("workforce_invalid_argument", "nothing to change");
      const { venues } = await readAcademy();
      if (venueId && !venues.has(venueId))
        throw coded.notFound("workforce_venue_not_found", "venue not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `updateTaskTemplate:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const done = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(TaskTemplateRow, { id: req.id as never }, LOCK);
            if (!row) throw templateNotFound();
            assertVenueWrite(
              a,
              "workforce.manage",
              venues,
              (row.venueId as string | null) ?? null,
              templateNotFound,
            );
            if (row.archivedAt) throw archived();
            const fields: string[] = [];
            if (name !== undefined && name !== row.name) {
              row.name = name;
              fields.push("name");
            }
            if (items !== undefined && JSON.stringify(items) !== JSON.stringify(row.items)) {
              row.items = items;
              fields.push("lines");
            }
            if (venueId !== undefined && venueId !== ((row.venueId as string | null) ?? null)) {
              checkKindVenue(row.kind as TaskTemplateKind, venueId);
              assertVenueWrite(a, "workforce.manage", venues, venueId, templateNotFound);
              row.venueId = venueId as never;
              fields.push("venueId");
            }
            if (fields.length) {
              row.updatedAt = new Date();
              row.version += 1;
              await em.flush();
            }
            return { fields, wire: taskTemplateWire(row) };
          });
          if (done.fields.length)
            await recordAudit(a, a.tenantID, {
              action: "workforce_task_template.updated",
              scopePath: auditScopePath(a),
              target: { type: "workforce_task_template", id: req.id },
              // The name and the lines stay out of the audit: only that they changed, and the count.
              changes: done.fields.map((f) =>
                f === "venueId"
                  ? { field: "venueId", after: done.wire.venueId, class: "internal" as const }
                  : f === "lines"
                    ? { field: "lines", after: done.wire.items.length, class: "internal" as const }
                    : { field: "nameChanged", after: true, class: "internal" as const },
              ),
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);

// --- archive ----------------------------------------------------------------------------------------

interface TaskTemplateActionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export const archiveTaskTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/task-templates/:id/archive",
  },
  async (req: TaskTemplateActionRequest): Promise<TaskTemplateWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceTaskTemplate", req.id);
      const { venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `archiveTaskTemplate:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const done = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(TaskTemplateRow, { id: req.id as never }, LOCK);
            if (!row) throw templateNotFound();
            assertVenueWrite(
              a,
              "workforce.manage",
              venues,
              (row.venueId as string | null) ?? null,
              templateNotFound,
            );
            if (row.archivedAt) return { changed: false, wire: taskTemplateWire(row) };
            const now = new Date();
            row.archivedAt = now;
            row.updatedAt = now;
            row.version += 1;
            await em.flush();
            return { changed: true, wire: taskTemplateWire(row) };
          });
          if (done.changed)
            await recordAudit(a, a.tenantID, {
              action: "workforce_task_template.archived",
              scopePath: auditScopePath(a),
              target: { type: "workforce_task_template", id: req.id },
              changes: [{ field: "archived", after: true, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);

// --- apply ------------------------------------------------------------------------------------------

interface ApplyTaskTemplateRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The shift the lines go on (`wsh_…`): live, not ended, at the template's venue when it has one. */
  shiftId: string;
}

interface ApplyTaskTemplateResponse {
  templateId: string;
  shiftId: string;
  /** The tasks written, in template order. */
  tasks: WorkforceTaskWire[];
}

export const applyTaskTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/task-templates/:id/apply",
  },
  async (req: ApplyTaskTemplateRequest): Promise<ApplyTaskTemplateResponse> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceTaskTemplate", req.id);
      const shiftId = checkId("workforceShift", req.shiftId);
      // The template is read within the caller's reach; the write is on the shift, on its venue's node.
      const reach = await loadVenueReach(a, ["workforce.manage"]);
      const { timeZone, venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `applyTaskTemplate:${req.id}:${shiftId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const orm = await getOrm();
          const run = () =>
            withTenant(orm, a, async (em) => {
              const template = await em.findOne(TaskTemplateRow, { id: req.id as never });
              if (!template) throw templateNotFound();
              if (template.venueId !== null)
                assertVenueReach(reach, template.venueId as string, templateNotFound);
              if (template.archivedAt) throw archived();
              // Locked: two applies on one shift can't both pass the cap or the "once" check.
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
              if (
                !fitsShift(
                  { venueId: (template.venueId as string | null) ?? null },
                  shift.venueId as string,
                )
              )
                throw coded.failedPrecondition(
                  "workforce_task_template_wrong_venue",
                  "that template belongs to another venue",
                );
              const live = await em.count(TaskRow, {
                shiftId: shiftId as never,
                templateId: template.id,
                state: { $ne: "cancelled" },
              } as never);
              if (live > 0)
                throw coded.failedPrecondition(
                  "workforce_task_template_applied",
                  "that template is already on this shift",
                );
              const held = await em.count(TaskRow, {
                shiftId: shiftId as never,
                state: { $ne: "cancelled" },
              });
              if (held + template.items.length > TASKS_PER_SHIFT_MAX)
                throw coded.invalidArgument(
                  "workforce_invalid_argument",
                  `a shift holds at most ${TASKS_PER_SHIFT_MAX} tasks`,
                );
              const dueOn = localDateOf(shift.startsAt, timeZone);
              const checklist = checklistOf(template.kind as TaskTemplateKind);
              const rows = template.items.map((title, position) =>
                em.create(TaskRow, {
                  id: newPublicId("workforceTask") as never,
                  tenantId: a.tenantID as never,
                  shiftId: shiftId as never,
                  staffId: null,
                  title,
                  dueOn,
                  state: "open",
                  doneBy: null,
                  doneAt: null,
                  templateId: template.id,
                  checklist,
                  position,
                  createdBy: a.userID as never,
                  createdAt: now,
                  updatedAt: now,
                }),
              );
              await em.flush();
              return {
                templateId: template.id as string,
                shiftId,
                venueId: shift.venueId as string,
                tasks: rows.map(taskWire),
              };
            });
          let out: Awaited<ReturnType<typeof run>>;
          try {
            out = await run();
          } catch (e) {
            // Two applies racing past the lock still can't double a line: the unique index says so.
            if (isUniqueViolation(e))
              throw coded.aborted(
                "workforce_task_template_applied",
                "that template was applied to this shift at the same time: look again",
              );
            throw e;
          }
          await recordAudit(a, a.tenantID, {
            action: "workforce_task_template.applied",
            scopePath: auditScopePath(a),
            target: { type: "workforce_task_template", id: out.templateId },
            changes: [
              { field: "shiftId", after: out.shiftId, class: "internal" },
              { field: "venueId", after: out.venueId, class: "internal" },
              { field: "tasks", after: out.tasks.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { templateId: out.templateId, shiftId: out.shiftId, tasks: out.tasks };
        },
      );
    }),
);
