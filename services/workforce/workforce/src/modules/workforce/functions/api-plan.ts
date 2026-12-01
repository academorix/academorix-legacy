import { newPublicId, withTenant } from "@academorix/db";
import { errorCodeOf, parseIsoDate, zonedWallToUtc, type ErrorCode } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { safety } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "./audit-publish.function";
import {
  assertModuleOn,
  assertVenueWrite,
  auditScopePath,
  checkId,
  inReach,
  loadVenueReach,
  managerCaller,
  readerCaller,
  venueWriteReach,
  type Caller,
  type VenueReach,
} from "./authz.function";
import { idempotencyStore } from "../../../infra/cache";
import { assertCanWork } from "../services/eligibility.service";
import {
  AssignmentRow,
  ShiftRow,
  TemplateRow,
  TemplateSlotRow,
  type ShiftEntity,
  type TemplateEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { announcePublished } from "./rota-notify";
import { cleanNote, countDays } from "./rules.function";
import {
  byFindingOrder,
  planFindings,
  publishReadiness,
  weekStartOf,
  type PlanFinding,
  type PlanRuleModes,
  type PlanShift,
  type PublishReadiness,
} from "./rules-plan";
import {
  APPLY_MAX_DAYS,
  cleanSlots,
  cleanTemplateName,
  plannedShifts,
  type SlotInput,
} from "./rules-templates";
import { isTakerRefusal, isUniqueViolation } from "./rules-swaps.function";
import { workforceSettings } from "../listeners/settings-read.listener";
import { readAcademy } from "./venues.function";
import {
  shiftWire,
  templateWire,
  type PlanFindingWire,
  type ShiftWire,
  type TemplateWire,
} from "../services/wire.service";

/*
 * The duty rota's planning (ACA-1340, W2): templates, the plan check, open shifts and publish.
 * Tenant and caller come from AuthData only. Every endpoint refuses while the `workforce` module is
 * off. Writes authorise, then assert the module, then take the Idempotency-Key.
 *
 *   POST /workforce/templates                  create a template for one venue with its slots (manage)
 *   GET  /workforce/templates                  the templates, newest first: venueId, includeArchived (view)
 *   PUT  /workforce/templates/:id              change name / note and / or REPLACE the slots (manage)
 *   POST /workforce/templates/:id/archive      archive a template (manage); shifts already made stay
 *   POST /workforce/templates/:id/apply        make DRAFT shifts for a period (dryRun previews) (manage)
 *   GET  /workforce/plan/check                 the planning findings for a period (view)
 *   GET  /workforce/open-shifts                shifts nobody holds yet (self: published ones the caller can take)
 *   POST /workforce/shifts/publish             publish the draft shifts of a period and tell the people on them (manage)
 *
 * A period is academy-local dates, from and to both included, at most 92 days. Findings are ids, closed
 * words and numbers (rules-plan.ts); the credential read is safety's `staffClearance`, never copied.
 * Publish (CTO ruling 26 Nov): a BLOCK finding refuses it and no reason overrides it (by default a
 * credential safety won't clear and a venue-day with no safeguarding lead; credentials that could
 * not be read refuse it too while that rule blocks). WARN findings (by default no first aider and
 * too little rest, 10 h; always an overlap, the weekly hours, leave and availability) need a
 * manager's override: `force: true` with a reason of 10 to 500 characters, recorded in the audit
 * with the kinds it overrode. Which rule blocks and which warns are academy settings.
 * The people told are only those holding the shifts newly published (event `workforce-rota-published`).
 *
 * Venue reach (authz.ts): templates and shifts of a venue outside the caller's reach are `not_found`.
 * Writes (a template's create, change, archive and apply; publish) check the venue's own node
 * (ACA-2649, CTO 28 Nov), whatever `branchManagersSeeAll` says: it widens what a branch manager
 * sees, never what they change. Publish with no venue publishes only the venues whose node the
 * caller manages (`venueWriteReach`).
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const LOCK = { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true } as const;
const DAY_MS = 86_400_000;
const APPLY_MAX_SHIFTS = 1000;
const OPEN_SHIFTS_MAX = 200;
const CLEARANCE_BATCH = 100;
const FORCE_REASON_MIN = 10;
const FORCE_REASON_MAX = 500;

const templateNotFound = () => coded.notFound("workforce_template_not_found", "template not found");
const venueNotFound = () => coded.notFound("workforce_venue_not_found", "venue not found");

// --- periods ----------------------------------------------------------------------------------------

interface Period {
  from: string;
  to: string;
}

/** Two academy-local dates, `to` not before `from`, at most 92 days. */
function parsePeriod(from: unknown, to: unknown): Period {
  const f = parseIsoDate(from, "from");
  const t = parseIsoDate(to, "to");
  if (countDays(f, t) > APPLY_MAX_DAYS)
    throw coded.invalidArgument(
      "workforce_invalid_window",
      `a period is at most ${APPLY_MAX_DAYS} days`,
    );
  return { from: f, to: t };
}

const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The instant a local date starts in the academy's zone. */
const startOfDay = (date: string, timeZone: string): Date =>
  zonedWallToUtc(`${date}T00:00`, timeZone);

/** The period as instants: from the start of `from` up to (not including) the start of the day after `to`. */
function instants(p: Period, timeZone: string): { start: Date; end: Date } {
  return { start: startOfDay(p.from, timeZone), end: startOfDay(addDays(p.to, 1), timeZone) };
}

// --- templates --------------------------------------------------------------------------------------

async function loadTemplateWire(em: Em, row: TemplateEntity): Promise<TemplateWire> {
  const slots = await em.find(TemplateSlotRow, { templateId: row.id });
  return templateWire(row, slots);
}

interface CreateTemplateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The facilities venue (`res_…`). */
  venueId: string;
  name: string;
  note?: string | null;
  slots: SlotInput[];
}

export const createTemplate = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/templates" },
  async (req: CreateTemplateRequest): Promise<TemplateWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("resource", req.venueId);
      const name = cleanTemplateName(req.name);
      const note = cleanNote(req.note, "note");
      const slots = cleanSlots(req.slots);
      // On the venue's own node (ACA-2649): a venue outside the caller's grant is not found.
      assertVenueWrite(
        a,
        "workforce.manage",
        (await readAcademy()).venues,
        req.venueId,
        venueNotFound,
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(TemplateRow, {
              id: newPublicId("workforceTemplate") as never,
              tenantId: a.tenantID as never,
              name,
              venueId: req.venueId as never,
              note,
              archivedAt: null,
              createdBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              version: 1,
            });
            // Write the template before its slots: workforce_shift_template_slots.template_id
            // references workforce_shift_templates(id), and the ids are plain columns (no ORM
            // relation), so one flush has no insert order between the two tables and puts the
            // later-created rows (the slots) first. Same transaction, so it still lands as one.
            await em.flush();
            const made = slots.map((s) =>
              em.create(TemplateSlotRow, {
                id: newPublicId("workforceTemplateSlot") as never,
                tenantId: a.tenantID as never,
                templateId: row.id,
                ...s,
                createdAt: now,
              }),
            );
            await em.flush();
            return templateWire(row, made);
          });
          await recordAudit(a, a.tenantID, {
            action: "workforce_template.created",
            scopePath: auditScopePath(a),
            target: { type: "workforce_template", id: out.id },
            changes: [
              { field: "venueId", after: out.venueId, class: "internal" },
              { field: "slots", after: out.slots.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

interface ListTemplatesRequest {
  venueId?: Query<string>;
  /** Also the archived ones (default: no). */
  includeArchived?: Query<boolean>;
}

export const listTemplates = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/templates" },
  async (req: ListTemplatesRequest): Promise<{ items: TemplateWire[] }> =>
    guard(async () => {
      const a = managerCaller(false);
      await assertModuleOn(a);
      if (req.venueId) checkId("resource", req.venueId);
      const reach = await loadVenueReach(a, ["workforce.view", "workforce.manage"]);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = (
          await em.find(
            TemplateRow,
            {
              ...(req.venueId ? { venueId: req.venueId as never } : {}),
              ...(req.includeArchived ? {} : { archivedAt: null }),
            },
            { orderBy: [{ createdAt: "desc" }, { id: "asc" }], limit: 200 },
          )
        ).filter((r) => inReach(reach, r.venueId as string));
        const slots = rows.length
          ? await em.find(TemplateSlotRow, { templateId: { $in: rows.map((r) => r.id) } })
          : [];
        return {
          items: rows.map((r) =>
            templateWire(
              r,
              slots.filter((s) => s.templateId === r.id),
            ),
          ),
        };
      });
    }),
);

interface UpdateTemplateRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  name?: string;
  note?: string | null;
  /** When present, REPLACES every slot of the template. */
  slots?: SlotInput[];
}

export const updateTemplate = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/workforce/templates/:id" },
  async (req: UpdateTemplateRequest): Promise<TemplateWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceTemplate", req.id);
      const name = req.name === undefined ? null : cleanTemplateName(req.name);
      const note = req.note === undefined ? undefined : cleanNote(req.note, "note");
      const slots = req.slots === undefined ? null : cleanSlots(req.slots);
      if (name === null && note === undefined && slots === null)
        throw coded.invalidArgument(
          "workforce_invalid_argument",
          "send a name, a note or the slots to change",
        );
      const { venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `updateTemplate:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(TemplateRow, { id: req.id as never }, LOCK);
            if (!row) throw templateNotFound();
            assertVenueWrite(a, "workforce.manage", venues, String(row.venueId), templateNotFound);
            if (row.archivedAt)
              throw coded.failedPrecondition(
                "workforce_template_archived",
                "that template is archived",
              );
            if (name !== null) row.name = name;
            if (note !== undefined) row.note = note;
            let current = await em.find(TemplateSlotRow, { templateId: row.id });
            if (slots !== null) {
              for (const s of current) em.remove(s);
              current = slots.map((s) =>
                em.create(TemplateSlotRow, {
                  id: newPublicId("workforceTemplateSlot") as never,
                  tenantId: a.tenantID as never,
                  templateId: row.id,
                  ...s,
                  createdAt: now,
                }),
              );
            }
            row.updatedAt = now;
            row.version += 1;
            await em.flush();
            return templateWire(row, current);
          });
          await recordAudit(a, a.tenantID, {
            action: "workforce_template.updated",
            scopePath: auditScopePath(a),
            target: { type: "workforce_template", id: out.id },
            changes: [
              { field: "slots", after: out.slots.length, class: "internal" },
              { field: "slotsReplaced", after: slots !== null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export const archiveTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/templates/:id/archive",
  },
  async (req: { id: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<TemplateWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceTemplate", req.id);
      const { venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `archiveTemplate:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const done = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(TemplateRow, { id: req.id as never }, LOCK);
            if (!row) throw templateNotFound();
            assertVenueWrite(a, "workforce.manage", venues, String(row.venueId), templateNotFound);
            const changed = !row.archivedAt;
            if (changed) {
              row.archivedAt = now;
              row.updatedAt = now;
              row.version += 1;
              await em.flush();
            }
            return { changed, wire: await loadTemplateWire(em, row) };
          });
          if (done.changed)
            await recordAudit(a, a.tenantID, {
              action: "workforce_template.archived",
              scopePath: auditScopePath(a),
              target: { type: "workforce_template", id: req.id },
              changes: [{ field: "slots", after: done.wire.slots.length, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);

// --- apply a template -------------------------------------------------------------------------------

interface ApplyTemplateRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** First academy-local date (YYYY-MM-DD). */
  fromDate: string;
  /** Last academy-local date, included. */
  toDate: string;
  /** True: work out the shifts and change nothing. */
  dryRun: boolean;
}

export interface ApplyItemWire {
  templateSlotId: string;
  seat: number;
  startsAt: string;
  endsAt: string;
  role: string;
  /** new: made (or would be) · exists: that slot seat already has a shift that day · past: already over */
  state: "new" | "exists" | "past";
  /** The shift made or already there; null for a dry run's new shift and for a past one. */
  shiftId: string | null;
}

export interface ApplyTemplateWire {
  dryRun: boolean;
  created: number;
  skippedExisting: number;
  skippedPast: number;
  items: ApplyItemWire[];
}

export const applyTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/templates/:id/apply",
  },
  async (req: ApplyTemplateRequest): Promise<ApplyTemplateWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceTemplate", req.id);
      const period = parsePeriod(req.fromDate, req.toDate);
      if (typeof req.dryRun !== "boolean")
        throw coded.invalidArgument("workforce_invalid_argument", "dryRun is true or false");
      const { timeZone, venues } = await readAcademy();
      const run = async (): Promise<{ wire: ApplyTemplateWire; venueId: string }> => {
        const now = new Date();
        return withTenant(await getOrm(), a, async (em) => {
          // The template row is locked: two applies of one template can't both make the same shifts.
          const t = await em.findOne(TemplateRow, { id: req.id as never }, LOCK);
          if (!t) throw templateNotFound();
          assertVenueWrite(a, "workforce.manage", venues, String(t.venueId), templateNotFound);
          if (t.archivedAt)
            throw coded.failedPrecondition(
              "workforce_template_archived",
              "that template is archived",
            );
          if (!venues.has(t.venueId as string)) throw venueNotFound();
          const slots = await em.find(TemplateSlotRow, { templateId: t.id });
          const planned = plannedShifts(
            slots.map((s) => ({
              id: s.id as string,
              weekday: s.weekday,
              startMinute: s.startMinute,
              endMinute: s.endMinute,
              role: s.role,
              requiredStaff: s.requiredStaff,
              requiredCredential: (s.requiredCredential ?? null) as never,
              offSite: s.offSite,
              remoteAllowed: s.remoteAllowed,
            })),
            period.from,
            period.to,
            timeZone,
          );
          if (planned.length > APPLY_MAX_SHIFTS)
            throw coded.invalidArgument(
              "workforce_invalid_window",
              `that period would make more than ${APPLY_MAX_SHIFTS} shifts: use a shorter one`,
            );
          const slotIds = [...new Set(planned.map((p) => p.slotId))];
          const existing: ShiftEntity[] = planned.length
            ? await em.find(ShiftRow, {
                templateSlotId: { $in: slotIds as never[] },
                startsAt: {
                  $gte: planned[0]!.startsAt,
                  $lte: planned[planned.length - 1]!.startsAt,
                },
              })
            : [];
          const key = (slot: string, seat: number | null, at: Date) =>
            `${slot}|${seat ?? 0}|${at.getTime()}`;
          const have = new Map(
            existing.map((s) => [
              key(s.templateSlotId as string, s.templateSeat ?? null, s.startsAt),
              s.id as string,
            ]),
          );
          const items: ApplyItemWire[] = [];
          for (const p of planned) {
            const k = key(p.slotId, p.seat, p.startsAt);
            const base = {
              templateSlotId: p.slotId,
              seat: p.seat,
              startsAt: p.startsAt.toISOString(),
              endsAt: p.endsAt.toISOString(),
              role: p.role,
            };
            const had = have.get(k);
            if (had) {
              items.push({ ...base, state: "exists", shiftId: had });
              continue;
            }
            if (p.endsAt.getTime() <= now.getTime()) {
              items.push({ ...base, state: "past", shiftId: null });
              continue;
            }
            let shiftId: string | null = null;
            if (!req.dryRun) {
              shiftId = newPublicId("workforceShift");
              em.create(ShiftRow, {
                id: shiftId as never,
                tenantId: a.tenantID as never,
                venueId: t.venueId,
                role: p.role,
                startsAt: p.startsAt,
                endsAt: p.endsAt,
                status: "open",
                offSite: p.offSite,
                remoteAllowed: p.remoteAllowed,
                note: null,
                createdBy: a.userID as never,
                createdAt: now,
                updatedAt: now,
                version: 1,
                publishedAt: null,
                publishedBy: null,
                templateSlotId: p.slotId as never,
                templateSeat: p.seat,
              });
            }
            items.push({ ...base, state: "new", shiftId });
          }
          if (!req.dryRun) await em.flush();
          const count = (s: ApplyItemWire["state"]) => items.filter((i) => i.state === s).length;
          return {
            venueId: t.venueId as string,
            wire: {
              dryRun: req.dryRun,
              created: req.dryRun ? 0 : count("new"),
              skippedExisting: count("exists"),
              skippedPast: count("past"),
              items,
            },
          };
        });
      };
      // A dry run changes nothing: no idempotency record, no audit.
      if (req.dryRun) return (await run()).wire;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `applyTemplate:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          let done: Awaited<ReturnType<typeof run>>;
          try {
            done = await run();
          } catch (e) {
            // Two applies racing past the lock still can't double a seat: the unique index says so.
            if (isUniqueViolation(e))
              throw coded.aborted(
                "workforce_shift_overlap",
                "that template was applied at the same time: look again",
              );
            throw e;
          }
          if (done.wire.created > 0)
            await recordAudit(a, a.tenantID, {
              action: "workforce_template.applied",
              scopePath: auditScopePath(a),
              target: { type: "workforce_template", id: req.id },
              changes: [
                { field: "fromDate", after: period.from, class: "internal" },
                { field: "toDate", after: period.to, class: "internal" },
                { field: "created", after: done.wire.created, class: "internal" },
                { field: "skippedExisting", after: done.wire.skippedExisting, class: "internal" },
                { field: "skippedPast", after: done.wire.skippedPast, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);

// --- the plan check ---------------------------------------------------------------------------------

interface PlanScope {
  period: Period;
  venueId: string | null;
  reach: VenueReach;
}

export interface PlanCheckWire {
  from: string;
  to: string;
  findings: PlanFindingWire[];
  blocks: number;
  warnings: number;
  /** False when safety could not be asked: the credential findings are missing, the rest are there. */
  credentialsChecked: boolean;
  minRestHours: number;
  maxWeeklyHours: number;
  /** Which ruled rule blocks and which warns, as the academy's settings say. */
  rules: PlanRuleModes;
  /** ready: publish at once; needs_override: a manager's reason; blocked: change the plan first. */
  publish: PublishReadiness;
  /** The warning kinds a manager's reason would override (closed words, sorted). */
  overridable: string[];
}

const ELIGIBILITY_FINDING: Readonly<Record<string, PlanFinding["kind"]>> = {
  workforce_taker_on_leave: "leave_clash",
  workforce_taker_unavailable: "unavailable",
};

/** Who safety won't clear today, by staff id (credential words stay in safety). Null: not asked. */
async function notCleared(staffIds: readonly string[]): Promise<Set<string> | null> {
  const out = new Set<string>();
  try {
    for (let i = 0; i < staffIds.length; i += CLEARANCE_BATCH) {
      const { staff } = await safety.staffClearance({
        staffIds: staffIds.slice(i, i + CLEARANCE_BATCH),
      });
      for (const s of staff) if (!s.ok) out.add(s.staffId);
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Every finding for the shifts that START in the period (and the venue, inside the caller's reach).
 * Hours and rest are measured across every venue and a margin of whole weeks around the period, so a
 * person's week is counted in full. Leave and availability come from `assertCanWork`, credentials
 * from safety. Reads and asks only: nothing is written.
 */
async function computePlan(
  a: Caller,
  scope: PlanScope,
): Promise<PlanCheckWire & { shiftIds: string[] }> {
  const [settings, academy] = await Promise.all([workforceSettings(a.tenantID), readAcademy()]);
  const tz = academy.timeZone;
  const win = instants(scope.period, tz);
  // Whole local weeks (Monday first) plus a day before, for the rest rule across the edge.
  const loadFrom = startOfDay(addDays(weekStartOf(scope.period.from), -1), tz);
  const loadTo = startOfDay(addDays(weekStartOf(scope.period.to), 7), tz);
  const now = Date.now();

  const {
    plan: planned,
    inScope: scoped,
    assigned: onDuty,
  } = await withTenant(await getOrm(), a, async (em) => {
    const shifts = await em.find(ShiftRow, {
      status: { $ne: "cancelled" },
      startsAt: { $lt: loadTo },
      endsAt: { $gt: loadFrom },
    });
    const live = shifts.length
      ? await em.find(AssignmentRow, {
          shiftId: { $in: shifts.map((s) => s.id) },
          status: { $ne: "released" },
        })
      : [];
    const holders = new Map<string, (string | null)[]>();
    for (const l of live)
      holders.set(l.shiftId as string, [
        ...(holders.get(l.shiftId as string) ?? []),
        l.staffId as string | null,
      ]);
    const plan: PlanShift[] = [];
    for (const s of shifts)
      for (const staffId of holders.get(s.id as string) ?? [null])
        plan.push({
          id: s.id as string,
          staffId,
          venueId: s.venueId as string,
          role: s.role,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
        });
    const inScope = new Set(
      shifts
        .filter(
          (s) =>
            s.startsAt >= win.start &&
            s.startsAt < win.end &&
            (!scope.venueId || s.venueId === scope.venueId) &&
            inReach(scope.reach, s.venueId as string),
        )
        .map((s) => s.id as string),
    );
    // Leave and availability, for the people on upcoming shifts of the period.
    const assigned = plan.filter(
      (p): p is PlanShift & { staffId: string } =>
        p.staffId !== null && inScope.has(p.id) && p.endsAt.getTime() > now,
    );
    const eligibility: PlanFinding[] = [];
    for (const p of assigned)
      try {
        await assertCanWork(
          em,
          p.staffId,
          { id: p.id, startsAt: p.startsAt, endsAt: p.endsAt },
          { timeZone: tz },
        );
      } catch (e) {
        if (!(e instanceof APIError && isTakerRefusal(errorCodeOf(e.details)))) throw e;
        const kind = ELIGIBILITY_FINDING[errorCodeOf(e.details) as ErrorCode];
        // An overlap is already reported by the rest rule (`overlap`).
        if (kind)
          eligibility.push({
            kind,
            severity: "warn",
            staffId: p.staffId,
            shiftId: p.id,
            value: null,
            limit: null,
          });
      }
    return { plan: { shifts: plan, eligibility }, inScope, assigned };
  });

  const found: PlanFinding[] = [
    ...planFindings({
      shifts: planned.shifts,
      minRestHours: settings.minRestHours,
      maxWeeklyHours: settings.maxWeeklyHours,
      timeZone: tz,
      modes: settings.rotaRules,
    }).filter((f) => f.shiftId !== null && scoped.has(f.shiftId)),
    ...planned.eligibility,
  ];

  const cleared = await notCleared([...new Set(onDuty.map((p) => p.staffId))]);
  if (cleared)
    for (const p of onDuty)
      if (cleared.has(p.staffId))
        found.push({
          kind: "credential_missing",
          severity: settings.rotaRules.credential,
          staffId: p.staffId,
          shiftId: p.id,
          value: null,
          limit: null,
        });

  found.sort(byFindingOrder);
  const credentialsChecked = cleared !== null;
  const { readiness, overridable } = publishReadiness(
    found,
    credentialsChecked,
    settings.rotaRules.credential,
  );
  return {
    from: scope.period.from,
    to: scope.period.to,
    findings: found,
    blocks: found.filter((f) => f.severity === "block").length,
    warnings: found.filter((f) => f.severity === "warn").length,
    credentialsChecked,
    minRestHours: settings.minRestHours,
    maxWeeklyHours: settings.maxWeeklyHours,
    rules: { ...settings.rotaRules },
    publish: readiness,
    overridable,
    shiftIds: [...scoped],
  };
}

interface PlanCheckRequest {
  /** First academy-local date (YYYY-MM-DD). */
  from: Query<string>;
  /** Last academy-local date, included. */
  to: Query<string>;
  venueId?: Query<string>;
}

export const planCheck = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/plan/check" },
  async (req: PlanCheckRequest): Promise<PlanCheckWire> =>
    guard(async () => {
      const a = managerCaller(false);
      await assertModuleOn(a);
      const period = parsePeriod(req.from, req.to);
      if (req.venueId) checkId("resource", req.venueId);
      const reach = await loadVenueReach(a, ["workforce.view", "workforce.manage"]);
      const { shiftIds: _ids, ...wire } = await computePlan(a, {
        period,
        venueId: req.venueId ?? null,
        reach,
      });
      void _ids;
      return wire;
    }),
);

// --- open shifts ------------------------------------------------------------------------------------

interface OpenShiftsRequest {
  from: Query<string>;
  to: Query<string>;
  venueId?: Query<string>;
}

export const listOpenShifts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/open-shifts" },
  async (req: OpenShiftsRequest): Promise<{ items: ShiftWire[] }> =>
    guard(async () => {
      const { a, staffId, all } = readerCaller();
      await assertModuleOn(a);
      const period = parsePeriod(req.from, req.to);
      if (req.venueId) checkId("resource", req.venueId);
      const { timeZone } = await readAcademy();
      const win = instants(period, timeZone);
      const reach = all ? await loadVenueReach(a, ["workforce.view", "workforce.manage"]) : null;
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          ShiftRow,
          {
            status: "open",
            startsAt: { $gte: win.start, $lt: win.end },
            endsAt: { $gt: new Date() },
            ...(req.venueId ? { venueId: req.venueId as never } : {}),
            // A person sees only what the rota has published; a manager or viewer sees drafts too.
            ...(all ? {} : { publishedAt: { $ne: null } }),
          },
          { orderBy: [{ startsAt: "asc" }, { id: "asc" }], limit: OPEN_SHIFTS_MAX },
        );
        const items: ShiftWire[] = [];
        for (const s of rows) {
          if (all) {
            if (inReach(reach, s.venueId as string)) items.push(shiftWire(s));
            continue;
          }
          try {
            await assertCanWork(
              em,
              staffId,
              { id: s.id as string, startsAt: s.startsAt, endsAt: s.endsAt },
              { timeZone },
            );
            items.push(shiftWire(s));
          } catch (e) {
            if (!(e instanceof APIError && isTakerRefusal(errorCodeOf(e.details)))) throw e;
          }
        }
        return { items };
      });
    }),
);

// --- publish ----------------------------------------------------------------------------------------

interface PublishRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  fromDate: string;
  toDate: string;
  venueId?: string;
  /** The manager's override: publish over the WARN findings of the period (needs `reason`). A BLOCK finding is never overridden. */
  force?: boolean;
  /** Why, 10 to 500 characters; audited with the kinds it overrode. */
  reason?: string | null;
}

export interface PublishWire {
  /** Draft shifts newly published. */
  published: number;
  /** People told: those holding the newly published shifts. */
  notifiedStaff: number;
  /** True when the manager's override was used (warnings were in the period). */
  forced: boolean;
  /** The warning kinds the override covered (closed words, sorted); empty without an override. */
  overridden: string[];
  blocks: number;
  warnings: number;
  credentialsChecked: boolean;
}

export const publishRota = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/shifts/publish" },
  async (req: PublishRequest): Promise<PublishWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      const period = parsePeriod(req.fromDate, req.toDate);
      if (req.venueId) checkId("resource", req.venueId);
      if (req.force !== undefined && typeof req.force !== "boolean")
        throw coded.invalidArgument("workforce_invalid_argument", "force is true or false");
      const force = req.force === true;
      const reason = cleanNote(req.reason, "reason", FORCE_REASON_MAX);
      if (force && (reason === null || reason.length < FORCE_REASON_MIN))
        throw coded.invalidArgument(
          "workforce_reason_required",
          `forcing a publish needs a reason of ${FORCE_REASON_MIN} to ${FORCE_REASON_MAX} characters`,
        );
      const { timeZone, venues } = await readAcademy();
      // The venue's own node (ACA-2649): one venue named is checked on it; with none, only the
      // venues whose node the caller manages are planned and published.
      if (req.venueId) assertVenueWrite(a, "workforce.manage", venues, req.venueId, venueNotFound);
      const reach = venueWriteReach(a, "workforce.manage", venues);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishRota",
          key: req.idempotencyKey,
        },
        async () => {
          const plan = await computePlan(a, { period, venueId: req.venueId ?? null, reach });
          // A block is never overridden; warnings need the manager's reason (CTO ruling 26 Nov).
          if (plan.publish === "blocked")
            throw coded.failedPrecondition(
              "workforce_publish_blocked",
              plan.blocks > 0
                ? `${plan.blocks} blocking finding${plan.blocks === 1 ? "" : "s"} in that period: change the plan; a reason does not override ${plan.blocks === 1 ? "it" : "them"}`
                : "credentials could not be checked: try again",
            );
          const overridden = plan.publish === "needs_override";
          if (overridden && !force)
            throw coded.failedPrecondition(
              "workforce_publish_needs_override",
              "warnings in that period: a manager publishes over them with a reason",
            );
          const win = instants(period, timeZone);
          const now = new Date();
          const done = await withTenant(await getOrm(), a, async (em) => {
            const rows = await em.find(
              ShiftRow,
              {
                status: { $ne: "cancelled" },
                publishedAt: null,
                startsAt: { $gte: win.start, $lt: win.end },
                ...(req.venueId ? { venueId: req.venueId as never } : {}),
              },
              LOCK,
            );
            const mine = rows.filter((r) => inReach(reach, r.venueId as string));
            const live = mine.length
              ? await em.find(AssignmentRow, {
                  shiftId: { $in: mine.map((r) => r.id) },
                  status: { $ne: "released" },
                })
              : [];
            for (const r of mine) {
              r.publishedAt = now;
              r.publishedBy = a.userID as never;
              r.updatedAt = now;
              r.version += 1;
            }
            await em.flush();
            return {
              count: mine.length,
              staffIds: [
                ...new Set(live.map((l) => l.staffId).filter((s): s is never => !!s)),
              ] as string[],
            };
          });
          if (done.count > 0) {
            await recordAudit(a, a.tenantID, {
              action: "workforce_rota.published",
              scopePath: auditScopePath(a),
              target: { type: "workforce_rota", id: a.tenantID },
              changes: [
                { field: "fromDate", after: period.from, class: "internal" },
                { field: "toDate", after: period.to, class: "internal" },
                { field: "shifts", after: done.count, class: "internal" },
                { field: "staff", after: done.staffIds.length, class: "internal" },
                { field: "warnings", after: plan.warnings, class: "internal" },
                { field: "overridden", after: overridden, class: "internal" },
                {
                  field: "overriddenKinds",
                  after: overridden ? plan.overridable.join(",") : null,
                  class: "internal",
                },
              ],
              reason: overridden ? reason : null,
              idempotencyKey: req.idempotencyKey,
            });
            await announcePublished(
              a.tenantID,
              done.staffIds,
              period.from,
              period.to,
              done.count,
              req.idempotencyKey,
            );
          }
          return {
            published: done.count,
            notifiedStaff: done.staffIds.length,
            forced: overridden,
            overridden: overridden ? plan.overridable : [],
            blocks: plan.blocks,
            warnings: plan.warnings,
            credentialsChecked: plan.credentialsChecked,
          };
        },
      );
    }),
);
