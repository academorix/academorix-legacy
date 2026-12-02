import { newPublicId, withTenant } from "@academorix/db";
import { parseIsoDateTime } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { iam } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import {
  assertModuleOn,
  auditScopePath,
  assertVenueWrite,
  checkId,
  limitOf,
  loadVenueReach,
  managerCaller,
  pageOf,
  readCursor,
  selfCaller,
  viewerCaller,
  type Page,
} from "../functions/authz.function";
import { idempotencyStore } from "../../../infra/cache";
import { assertCanWork } from "../services/eligibility.service";
import {
  AssignmentRow,
  ShiftRow,
  SwapRow,
  TaskRow,
  type ShiftEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  cleanNote,
  parseShiftWindow,
  ROLE_MAX,
  SHIFT_STATUSES,
  type ShiftStatus,
} from "../functions/rules.function";
import { announceChange } from "../functions/rota-notify";
import { academyTimeZone, readAcademy } from "../functions/venues.function";
import {
  assignmentWire,
  shiftWire,
  type AssignmentWire,
  type ShiftWire,
  type ShiftWithAssignmentsWire,
} from "../services/wire.service";

/*
 * The duty rota's base (W1 / W2 minimum): a shift (venue, role, start, end) and who is on it.
 * Tenant and caller come from AuthData only. Every endpoint refuses while the `workforce` module
 * is off for the academy (`workforce_module_off`). Writes take an Idempotency-Key and are
 * authorised before `idempotent()`.
 *
 *   POST /workforce/shifts                    create a shift (manage)
 *   GET  /workforce/shifts                    the rota: from, to, venueId, status, cursor, limit (view)
 *   GET  /workforce/my-shifts                 my own live assignments' shifts (self)
 *   POST /workforce/shifts/:id/assign         put a staff member on a shift; replaces who was on it (manage)
 *   POST /workforce/shifts/:id/cancel         cancel a shift; its open swaps and open tasks are cancelled (manage)
 *   POST /workforce/assignments/:id/confirm   the person on a shift confirms it (self, own)
 *
 * An assignment is refused (failed_precondition) when the person is on approved leave, outside
 * their availability or already on an overlapping shift (`eligibility.ts`). One live assignment
 * per shift: assigning someone else releases the previous person (audited as one change).
 *
 * Venue reach (`authz.ts` header, setting `workforce.rota.branchManagersSeeAll`): the list is
 * narrowed to the venues the caller reaches when the setting is off and simply leaves the others
 * out. Writes (create, assign, cancel) always check the venue's own node (ACA-2649), whatever the
 * setting: a shift of a venue outside the caller's grant is `workforce_shift_not_found` (never
 * permission_denied); a create at such a venue is `workforce_venue_not_found`.
 */

const Q_STATUS: ReadonlySet<string> = new Set(SHIFT_STATUSES);

export interface MyShiftWire extends ShiftWire {
  assignmentId: string;
  assignmentStatus: AssignmentWire["status"];
}

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** Row lock for a shift that is about to change (a fresh read, held to the end of the transaction). */
const LOCK = { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true } as const;

const shiftNotFound = () => coded.notFound("workforce_shift_not_found", "shift not found");

async function liveAssignments(em: Em, shiftIds: readonly string[]) {
  if (shiftIds.length === 0) return new Map<string, AssignmentWire[]>();
  const rows = await em.find(
    AssignmentRow,
    { shiftId: { $in: shiftIds as never[] }, status: { $ne: "released" } },
    { orderBy: { createdAt: "asc" } },
  );
  const by = new Map<string, AssignmentWire[]>();
  for (const r of rows) {
    const w = assignmentWire(r);
    by.set(w.shiftId, [...(by.get(w.shiftId) ?? []), w]);
  }
  return by;
}

async function withAssignments(em: Em, row: ShiftEntity): Promise<ShiftWithAssignmentsWire> {
  const by = await liveAssignments(em, [row.id as string]);
  return { ...shiftWire(row), assignments: by.get(row.id as string) ?? [] };
}

function optionalInstant(v: string | undefined, field: string): Date | null {
  return v ? new Date(parseIsoDateTime(v, field)) : null;
}

// --- create ---------------------------------------------------------------------------------------

interface CreateShiftRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The facilities venue (`res_…`). */
  venueId: string;
  role: string;
  startsAt: string;
  endsAt: string;
  /** Worked away from the venue: a phone clock-in is not place-checked against the pin. */
  offSite?: boolean;
  /** May be worked from anywhere (a phone clock-in is not refused away from the venue). */
  remoteAllowed?: boolean;
  note?: string | null;
}

export const createShift = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/shifts" },
  async (req: CreateShiftRequest): Promise<ShiftWithAssignmentsWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("resource", req.venueId);
      const role = typeof req.role === "string" ? req.role.trim() : "";
      if (!role || role.length > ROLE_MAX)
        throw coded.invalidArgument(
          "workforce_invalid_argument",
          `role is 1 to ${ROLE_MAX} characters`,
        );
      const window = parseShiftWindow(req.startsAt, req.endsAt);
      if (window.endsAt.getTime() <= Date.now())
        throw coded.invalidArgument("workforce_shift_in_past", "a shift can't end in the past");
      const note = cleanNote(req.note, "note");
      for (const flag of [req.offSite, req.remoteAllowed])
        if (flag !== undefined && typeof flag !== "boolean")
          throw coded.invalidArgument(
            "workforce_invalid_argument",
            "offSite and remoteAllowed are true or false",
          );
      // On the venue's own node (ACA-2649): a venue outside the caller's grant is not found.
      assertVenueWrite(a, "workforce.manage", (await readAcademy()).venues, req.venueId, () =>
        coded.notFound("workforce_venue_not_found", "venue not found"),
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createShift",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(ShiftRow, {
              id: newPublicId("workforceShift") as never,
              tenantId: a.tenantID as never,
              venueId: req.venueId as never,
              role,
              startsAt: window.startsAt,
              endsAt: window.endsAt,
              status: "open",
              offSite: req.offSite ?? false,
              remoteAllowed: req.remoteAllowed ?? false,
              note,
              createdBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              version: 1,
            });
            await em.flush();
            return withAssignments(em, row);
          });
          await recordAudit(a, a.tenantID, {
            action: "workforce_shift.created",
            scopePath: auditScopePath(a),
            target: { type: "workforce_shift", id: out.id },
            changes: [
              { field: "venueId", after: out.venueId, class: "internal" },
              { field: "role", after: out.role, class: "internal" },
              { field: "startsAt", after: out.startsAt, class: "internal" },
              { field: "endsAt", after: out.endsAt, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- the rota -------------------------------------------------------------------------------------

interface ListShiftsRequest {
  /** Shifts that end after this instant (ISO). */
  from?: Query<string>;
  /** Shifts that start before this instant (ISO). */
  to?: Query<string>;
  venueId?: Query<string>;
  /** open | assigned | cancelled */
  status?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listShifts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/shifts" },
  async (req: ListShiftsRequest): Promise<Page<ShiftWithAssignmentsWire>> =>
    guard(async () => {
      const a = viewerCaller();
      await assertModuleOn(a);
      const from = optionalInstant(req.from, "from");
      const to = optionalInstant(req.to, "to");
      if (req.venueId) checkId("resource", req.venueId);
      if (req.status && !Q_STATUS.has(req.status))
        throw coded.invalidArgument("workforce_invalid_argument", "unknown status");
      const cursor = readCursor(req.cursor, "workforceShift");
      const limit = limitOf(req.limit);
      // With the setting off, only the venues the caller reaches (a venue asked for outside them: nothing).
      const reach = await loadVenueReach(a, ["workforce.view"]);
      if (reach !== null && (reach.size === 0 || (req.venueId && !reach.has(req.venueId))))
        return { items: [], nextCursor: null };
      const venueFilter = req.venueId
        ? { venueId: req.venueId as never }
        : reach !== null
          ? { venueId: { $in: [...reach] as never[] } }
          : {};
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          ShiftRow,
          {
            ...(from ? { endsAt: { $gt: from } } : {}),
            ...(to ? { startsAt: { $lt: to } } : {}),
            ...venueFilter,
            ...(req.status ? { status: req.status as ShiftStatus } : {}),
            ...(cursor
              ? {
                  $or: [
                    { startsAt: { $gt: cursor.at } },
                    { startsAt: cursor.at, id: { $gt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ startsAt: "asc" }, { id: "asc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.startsAt, id: r.id as string }));
        const by = await liveAssignments(
          em,
          page.rows.map((r) => r.id as string),
        );
        return {
          items: page.rows.map((r) => ({
            ...shiftWire(r),
            assignments: by.get(r.id as string) ?? [],
          })),
          nextCursor: page.nextCursor,
        };
      });
    }),
);

interface MyShiftsRequest {
  from?: Query<string>;
  to?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const myShifts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/my-shifts" },
  async (req: MyShiftsRequest): Promise<Page<MyShiftWire>> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      const from = optionalInstant(req.from, "from");
      const to = optionalInstant(req.to, "to");
      const cursor = readCursor(req.cursor, "workforceShift");
      const limit = limitOf(req.limit);
      return withTenant(await getOrm(), a, async (em) => {
        const mine = await em.find(AssignmentRow, {
          staffId: staffId as never,
          status: { $ne: "released" },
        });
        if (mine.length === 0) return { items: [], nextCursor: null };
        const rows = await em.find(
          ShiftRow,
          {
            id: { $in: mine.map((m) => m.shiftId as string) as never[] },
            ...(from ? { endsAt: { $gt: from } } : {}),
            ...(to ? { startsAt: { $lt: to } } : {}),
            ...(cursor
              ? {
                  $or: [
                    { startsAt: { $gt: cursor.at } },
                    { startsAt: cursor.at, id: { $gt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ startsAt: "asc" }, { id: "asc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.startsAt, id: r.id as string }));
        const byShift = new Map(mine.map((m) => [m.shiftId as string, m]));
        return {
          items: page.rows.map((r) => {
            const m = byShift.get(r.id as string)!;
            return {
              ...shiftWire(r),
              assignmentId: m.id as string,
              assignmentStatus: m.status as AssignmentWire["status"],
            };
          }),
          nextCursor: page.nextCursor,
        };
      });
    }),
);

// --- assign ---------------------------------------------------------------------------------------

interface AssignShiftRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The staff member (`usr_…`) who takes the shift. */
  staffId: string;
}

export const assignShift = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/shifts/:id/assign",
  },
  async (req: AssignShiftRequest): Promise<ShiftWithAssignmentsWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceShift", req.id);
      checkId("user", req.staffId);
      // Only someone who holds a staff role in this academy now can be put on a shift.
      if (!(await iam.activeStaff({ userIds: [req.staffId] })).userIds.includes(req.staffId))
        throw coded.notFound("workforce_staff_not_found", "staff member not found");
      const { timeZone, venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `assign:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const done = await withTenant(await getOrm(), a, async (em) => {
            // The shift row is locked before its assignments are read: a swap being approved on
            // the same shift locks it first too, so the two can't interleave.
            const shift = await em.findOne(ShiftRow, { id: req.id as never }, LOCK);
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
            const live = await em.find(AssignmentRow, {
              shiftId: req.id as never,
              status: { $ne: "released" },
            });
            if (live.some((l) => l.staffId === req.staffId))
              return {
                changed: false,
                replaced: 0,
                touched: [] as string[],
                published: false,
                shift: await withAssignments(em, shift),
              };
            // One overlap check at a time per person, so two rota writes can't both pass it.
            await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
              `workforce:staff:${a.tenantID}:${req.staffId}`,
            ]);
            await assertCanWork(
              em,
              req.staffId,
              { id: req.id, startsAt: shift.startsAt, endsAt: shift.endsAt },
              { timeZone },
            );
            for (const l of live) l.status = "released";
            em.create(AssignmentRow, {
              id: newPublicId("workforceAssignment") as never,
              tenantId: a.tenantID as never,
              shiftId: req.id as never,
              staffId: req.staffId as never,
              status: "assigned",
              assignedBy: a.userID as never,
              createdAt: now,
            });
            shift.status = "assigned";
            shift.updatedAt = now;
            shift.version += 1;
            await em.flush();
            return {
              changed: true,
              replaced: live.length,
              // A published shift tells only the people the change touches: who left and who arrived.
              touched: [...live.map((l) => l.staffId as string | null), req.staffId].filter(
                (x): x is string => !!x,
              ),
              published: shift.publishedAt !== null,
              shift: await withAssignments(em, shift),
            };
          });
          if (done.changed)
            await recordAudit(a, a.tenantID, {
              action: "workforce_shift.assigned",
              scopePath: auditScopePath(a),
              target: { type: "workforce_shift", id: req.id },
              changes: [
                { field: "staffId", after: req.staffId, class: "internal" },
                { field: "replacedAssignments", after: done.replaced, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          if (done.changed && done.published)
            await announceChange(
              a.tenantID,
              done.touched,
              { id: req.id, version: done.shift.version, startsAt: new Date(done.shift.startsAt) },
              timeZone,
            );
          return done.shift;
        },
      );
    }),
);

// --- cancel ---------------------------------------------------------------------------------------

interface CancelShiftRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  reason?: string | null;
}

export const cancelShift = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/shifts/:id/cancel",
  },
  async (req: CancelShiftRequest): Promise<ShiftWithAssignmentsWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceShift", req.id);
      const reason = cleanNote(req.reason, "reason");
      const { venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `cancel:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const done = await withTenant(await getOrm(), a, async (em) => {
            const shift = await em.findOne(ShiftRow, { id: req.id as never }, LOCK);
            if (!shift) throw shiftNotFound();
            assertVenueWrite(a, "workforce.manage", venues, String(shift.venueId), shiftNotFound);
            if (shift.status === "cancelled")
              return {
                changed: false,
                swaps: 0,
                tasks: 0,
                touched: [] as string[],
                published: false,
                shift: await withAssignments(em, shift),
              };
            shift.status = "cancelled";
            shift.updatedAt = now;
            shift.version += 1;
            // A swap or cover offer on a cancelled shift (or offering it) can't go ahead.
            const swaps = await em.find(SwapRow, {
              state: { $in: ["asked", "accepted"] },
              $or: [{ shiftId: req.id as never }, { offeredShiftId: req.id as never }],
            });
            for (const s of swaps) {
              s.state = "cancelled";
              s.updatedAt = now;
            }
            // Its open duty tasks go with it (done ones stay as the record of what was done).
            const tasks = await em.find(TaskRow, { shiftId: req.id as never, state: "open" });
            for (const t of tasks) {
              t.state = "cancelled";
              t.updatedAt = now;
            }
            await em.flush();
            const held = await liveAssignments(em, [req.id]);
            return {
              changed: true,
              swaps: swaps.length,
              tasks: tasks.length,
              // A published shift tells only whoever held it.
              touched: (held.get(req.id) ?? [])
                .map((l) => l.staffId)
                .filter((x): x is string => !!x),
              published: shift.publishedAt !== null,
              shift: await withAssignments(em, shift),
            };
          });
          if (done.changed)
            await recordAudit(a, a.tenantID, {
              action: "workforce_shift.cancelled",
              scopePath: auditScopePath(a),
              target: { type: "workforce_shift", id: req.id },
              changes: [
                { field: "swapsCancelled", after: done.swaps, class: "internal" },
                { field: "tasksCancelled", after: done.tasks, class: "internal" },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
          if (done.changed && done.published)
            await announceChange(
              a.tenantID,
              done.touched,
              { id: req.id, version: done.shift.version, startsAt: new Date(done.shift.startsAt) },
              await academyTimeZone(),
            );
          return done.shift;
        },
      );
    }),
);

// --- confirm --------------------------------------------------------------------------------------

export const confirmAssignment = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/assignments/:id/confirm",
  },
  async (req: { id: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<AssignmentWire> =>
    guard(async () => {
      // The staff member is the caller, never a request field: another person's assignment is not found.
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforceAssignment", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `confirm:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const done = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(AssignmentRow, {
              id: req.id as never,
              staffId: staffId as never,
              status: { $ne: "released" },
            });
            if (!row)
              throw coded.notFound("workforce_assignment_not_found", "assignment not found");
            if (row.status === "confirmed") return { changed: false, wire: assignmentWire(row) };
            const shift = await em.findOne(ShiftRow, { id: row.shiftId as never });
            if (!shift || shift.status === "cancelled")
              throw coded.failedPrecondition(
                "workforce_shift_cancelled",
                "that shift was cancelled",
              );
            row.status = "confirmed";
            await em.flush();
            return { changed: true, wire: assignmentWire(row) };
          });
          if (done.changed)
            await recordAudit(a, a.tenantID, {
              action: "workforce_shift.confirmed",
              scopePath: auditScopePath(a),
              target: { type: "workforce_shift", id: done.wire.shiftId },
              changes: [{ field: "assignmentId", after: done.wire.id, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);
