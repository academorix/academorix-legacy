import { newPublicId, withTenant } from "@academorix/db";
import { InvalidInputError, localDateOf, parseIsoDate } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { iam } from "~encore/clients";

import { can } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import {
  assertModuleOn,
  assertStaffWrite,
  auditScopePath,
  checkId,
  limitOf,
  managerCaller,
  pageOf,
  readCursor,
  readerCaller,
  selfCaller,
  type Caller,
  type Page,
} from "../functions/authz.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AvailabilityRow,
  LeaveBalanceRow,
  LeaveRequestRow,
  type LeaveRequestEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  cleanNote,
  LEAVE_KINDS,
  LEAVE_STATES,
  type AvailabilityKind,
  type LeaveKind,
} from "../functions/rules.function";
import {
  assertNotice,
  assertWithinBalance,
  LeaveRuleError,
  overlapsLive,
  parseAvailability,
  parseBalance,
  parseLeaveRequest,
  remainingDays,
  splitDaysByYear,
  usedDays,
  yearsOf,
  type LeaveSpan,
} from "../functions/rules-leave.function";
import { workforceSettings } from "../listeners/settings-read.listener";
import { academyTimeZone } from "../functions/venues.function";
import {
  availabilityWire,
  leaveBalanceWire,
  leaveWire,
  type AvailabilityWire,
  type LeaveBalanceWire,
  type LeaveWire,
} from "../services/wire.service";

/*
 * W4: availability (weekly and per-date windows) and leave with entitlement balances. Tenant and
 * caller come from AuthData only; on a self endpoint the staff member is the caller, never a
 * request field. Every endpoint refuses while the `workforce` module is off for the academy
 * (`workforce_module_off`). Writes take an Idempotency-Key and are authorised before `idempotent()`.
 *
 *   PUT  /workforce/availability               replace my own windows in one transaction (self)
 *   GET  /workforce/availability               my windows; ?staffId for anyone's (view / manage)
 *   POST /workforce/leave                      ask for leave: state `requested` (self)
 *   GET  /workforce/leave                      mine; everyone's with view / manage; filters + cursor
 *   POST /workforce/leave/:id/approve          approve a requested request (manage)
 *   POST /workforce/leave/:id/decline          decline a requested request (manage)
 *   POST /workforce/leave/:id/cancel           withdraw my request: requested, or approved before it starts (self)
 *   PUT  /workforce/leave-balances/:staffId    set the entitlement for (staff, year, kind) (manage)
 *   GET  /workforce/leave-balances             entitled, used, remaining; mine, or all with view / manage
 *
 * Approved leave changes nothing else: `eligibility.ts` already reads it when a shift is assigned
 * or swapped. Used days are computed from APPROVED requests of the year and kind (a request that
 * spans two years is split in proportion to the calendar days in each), never stored.
 *
 * Decisions: a manager may not decide their own request unless they are the academy's only
 * `workforce.manage` holder (then audited `selfDecided`); the refusal reuses
 * `workforce_missing_permission` (no dedicated code is registered). A decision runs on the row
 * locked for update and only on a `requested` request: any other state answers `aborted`
 * (`workforce_leave_closed`), so two managers never both decide.
 *
 * A leave `note` and `decisionNote` are personal (a sick-leave reason): they are on the wire for the
 * person and the managers, and never in the audit (ids, kinds, counts and dates only).
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** A rule's refusal as the API error carrying its registered code. */
function asApi(e: LeaveRuleError) {
  return e.kind === "precondition"
    ? coded.failedPrecondition(e.code, e.message)
    : coded.invalidArgument(e.code, e.message);
}

/** `guard`, plus the pure rules' refusals mapped onto coded API errors. */
function guarded<T>(fn: () => Promise<T>): Promise<T> {
  return guard(async () => {
    try {
      return await fn();
    } catch (e) {
      throw e instanceof LeaveRuleError ? asApi(e) : e;
    }
  });
}

function noteOf(v: unknown, field: string): string | null {
  try {
    return cleanNote(v, field);
  } catch (e) {
    if (e instanceof InvalidInputError)
      throw coded.invalidArgument("workforce_note_too_long", e.message);
    throw e;
  }
}

/**
 * A per-person advisory lock held to the end of the transaction (it releases on commit or
 * rollback): two writes for the same person and `key` run one after the other, and the second
 * reads what the first committed. Used where a check reads rows another request could change.
 */
async function lockPerson(em: Em, tenantId: string, key: string): Promise<void> {
  await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
    `workforce:${tenantId}:${key}`,
  ]);
}

/** A sick-leave kind and dates say why someone is away: personal data in the audit. */
const kindClass = (kind: string): "pii" | "internal" => (kind === "sick" ? "pii" : "internal");

const leaveNotFound = () => coded.notFound("workforce_leave_not_found", "leave request not found");

const spanOf = (r: LeaveRequestEntity): LeaveSpan => ({
  id: r.id as string,
  kind: r.kind as LeaveKind,
  state: r.state as LeaveSpan["state"],
  fromDate: r.fromDate,
  toDate: r.toDate,
  days: r.days,
});

/** Only a viewer or manager may name another person; everyone else sees their own. */
function whose(who: { staffId: string; all: boolean }, asked: string | undefined): string | null {
  if (asked === undefined || asked === "") return who.all ? null : who.staffId;
  checkId("user", asked);
  if (asked !== who.staffId && !who.all)
    throw coded.permissionDenied(
      "workforce_missing_permission",
      "missing permission workforce.view",
    );
  return asked;
}

// --- availability ---------------------------------------------------------------------------------

interface AvailabilityWindowInput {
  kind: AvailabilityKind;
  /** 0 (Sunday) to 6; only for a weekly window. */
  weekday?: number | null;
  /** YYYY-MM-DD; only for a date window. */
  onDate?: string | null;
  /** Minutes of the academy's day, 0..1440. */
  fromMinute: number;
  toMinute: number;
  available: boolean;
  note?: string | null;
}

interface SaveAvailabilityRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The whole set: it replaces what the caller had (an empty list clears it). At most 40. */
  windows: AvailabilityWindowInput[];
}

export interface AvailabilityList {
  items: AvailabilityWire[];
}

const byWindow = (a: AvailabilityWire, b: AvailabilityWire): number =>
  a.kind.localeCompare(b.kind) ||
  (a.weekday ?? 0) - (b.weekday ?? 0) ||
  (a.onDate ?? "").localeCompare(b.onDate ?? "") ||
  a.fromMinute - b.fromMinute;

export const saveAvailability = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/workforce/availability" },
  async (req: SaveAvailabilityRequest): Promise<AvailabilityList> =>
    guarded(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      const windows = parseAvailability(req.windows);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "availability:save",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            await lockPerson(em, a.tenantID, `wav:${staffId}`);
            await em.nativeDelete(AvailabilityRow, { staffId: staffId as never });
            for (const w of windows)
              em.create(AvailabilityRow, {
                id: newPublicId("workforceAvailability") as never,
                tenantId: a.tenantID as never,
                staffId: staffId as never,
                kind: w.kind,
                weekday: w.weekday,
                onDate: w.onDate,
                fromMinute: w.fromMinute,
                toMinute: w.toMinute,
                available: w.available,
                note: w.note,
                createdAt: now,
                updatedAt: now,
              });
            await em.flush();
            return (await em.find(AvailabilityRow, { staffId: staffId as never }))
              .map(availabilityWire)
              .sort(byWindow);
          });
          await recordAudit(a, a.tenantID, {
            action: "workforce_availability.saved",
            scopePath: auditScopePath(a),
            target: { type: "workforce_availability", id: staffId },
            changes: [
              { field: "windows", after: out.length, class: "internal" },
              {
                field: "weeklyWindows",
                after: out.filter((w) => w.kind === "weekly").length,
                class: "internal",
              },
              {
                field: "dateWindows",
                after: out.filter((w) => w.kind === "date").length,
                class: "internal",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { items: out };
        },
      );
    }),
);

interface GetAvailabilityRequest {
  /** Another person's windows (`usr_…`): only with `workforce.view` / `workforce.manage`. */
  staffId?: Query<string>;
}

export const getAvailability = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/availability" },
  async (req: GetAvailabilityRequest): Promise<AvailabilityList> =>
    guarded(async () => {
      const who = readerCaller();
      await assertModuleOn(who.a);
      // Without `staffId` it is the caller's own windows, for viewers too.
      const staffId = whose(who, req.staffId) ?? who.staffId;
      return withTenant(await getOrm(), who.a, async (em) => ({
        items: (await em.find(AvailabilityRow, { staffId: staffId as never }))
          .map(availabilityWire)
          .sort(byWindow),
      }));
    }),
);

// --- leave: balances ------------------------------------------------------------------------------

/**
 * Annual leave against the entitlement of every year the range touches that has a balance row.
 * `known` is true only when every touched year has one; with no row for a year the entitlement is
 * unset and that year allows. `remaining` is the least left (before this request) of the known years.
 */
async function annualBalance(
  em: Em,
  staffId: string,
  range: { fromDate: string; toDate: string; days: number },
  exceptId?: string,
): Promise<{ known: boolean; remaining: number | null }> {
  const years = yearsOf(range.fromDate, range.toDate);
  const rows = await em.find(LeaveBalanceRow, {
    staffId: staffId as never,
    kind: "annual",
    year: { $in: years },
  });
  if (rows.length === 0) return { known: false, remaining: null };
  const approved = await em.find(LeaveRequestRow, {
    staffId: staffId as never,
    kind: "annual",
    state: "approved",
    fromDate: { $lte: `${years[years.length - 1]}-12-31` },
    toDate: { $gte: `${years[0]}-01-01` },
  });
  const spans = approved.map(spanOf);
  const share = splitDaysByYear(range.fromDate, range.toDate, range.days);
  let remaining: number | null = null;
  for (const row of rows) {
    const used = usedDays(spans, row.year, "annual", exceptId);
    assertWithinBalance(row.year, row.entitledDays, used, share.get(row.year) ?? 0);
    const left = remainingDays(row.entitledDays, used);
    remaining = remaining === null ? left : Math.min(remaining, left);
  }
  return { known: rows.length === years.length, remaining };
}

// --- leave: ask -----------------------------------------------------------------------------------

interface RequestLeaveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** annual | sick | unpaid | other */
  kind: LeaveKind;
  /** YYYY-MM-DD, the first day away. */
  fromDate: string;
  /** YYYY-MM-DD, the last day away (not before fromDate). */
  toDate: string;
  /** The whole working days away: 1 up to the calendar days from fromDate to toDate. */
  days: number;
  note?: string | null;
}

export interface LeaveRequestedWire extends LeaveWire {
  /** True when annual leave was checked against an entitlement; false = none set (or not annual). */
  balanceKnown: boolean;
  /** Annual days left before this request, in the tightest year touched; null when unknown. */
  remainingDays: number | null;
}

export const requestLeave = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/leave" },
  async (req: RequestLeaveRequest): Promise<LeaveRequestedWire> =>
    guarded(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      const leave = parseLeaveRequest(req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "leave:request",
          key: req.idempotencyKey,
        },
        async () => {
          // The notice rule (annual leave only), read before any write.
          if (leave.kind === "annual") {
            const { noticeDays } = await workforceSettings(a.tenantID);
            if (noticeDays > 0)
              assertNotice(
                leave.kind,
                leave.fromDate,
                localDateOf(new Date(), await academyTimeZone()),
                noticeDays,
              );
          }
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            // One request at a time per person: the overlap and balance checks read their rows.
            await lockPerson(em, a.tenantID, `leave:${staffId}`);
            const mine = await em.find(LeaveRequestRow, {
              staffId: staffId as never,
              state: { $in: ["requested", "approved"] },
              fromDate: { $lte: leave.toDate },
              toDate: { $gte: leave.fromDate },
            });
            if (overlapsLive(mine.map(spanOf), leave.fromDate, leave.toDate))
              throw coded.failedPrecondition(
                "workforce_leave_overlap",
                "you already have leave requested or approved on those days",
              );
            const balance =
              leave.kind === "annual"
                ? await annualBalance(em, staffId, leave)
                : { known: false, remaining: null };
            const row = em.create(LeaveRequestRow, {
              id: newPublicId("workforceLeave") as never,
              tenantId: a.tenantID as never,
              staffId: staffId as never,
              kind: leave.kind,
              fromDate: leave.fromDate,
              toDate: leave.toDate,
              days: leave.days,
              note: leave.note,
              state: "requested",
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return {
              ...leaveWire(row),
              balanceKnown: balance.known,
              remainingDays: balance.remaining,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "workforce_leave.requested",
            scopePath: auditScopePath(a),
            target: { type: "workforce_leave", id: out.id },
            changes: [
              { field: "staffId", after: staffId, class: "internal" },
              { field: "kind", after: out.kind, class: kindClass(out.kind) },
              { field: "fromDate", after: out.fromDate, class: kindClass(out.kind) },
              { field: "toDate", after: out.toDate, class: kindClass(out.kind) },
              { field: "days", after: out.days, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- leave: list ----------------------------------------------------------------------------------

interface ListLeaveRequest {
  /** Another person's requests (`usr_…`): only with `workforce.view` / `workforce.manage`. */
  staffId?: Query<string>;
  /** requested | approved | declined | cancelled */
  state?: Query<string>;
  /** annual | sick | unpaid | other */
  kind?: Query<string>;
  /** Requests that end on or after this date (YYYY-MM-DD). */
  from?: Query<string>;
  /** Requests that start on or before this date (YYYY-MM-DD). */
  to?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

const Q_STATE: ReadonlySet<string> = new Set(LEAVE_STATES);
const Q_KIND: ReadonlySet<string> = new Set(LEAVE_KINDS);
function queryDate(v: string | undefined, field: string): string | null {
  if (v === undefined || v === "") return null;
  try {
    return parseIsoDate(v, field);
  } catch (e) {
    if (e instanceof InvalidInputError || e instanceof RangeError)
      throw coded.invalidArgument(
        "workforce_invalid_argument",
        `${field} must be a date like 2026-09-01`,
      );
    throw e;
  }
}

export const listLeave = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/leave" },
  async (req: ListLeaveRequest): Promise<Page<LeaveWire>> =>
    guarded(async () => {
      const who = readerCaller();
      await assertModuleOn(who.a);
      const staffId = whose(who, req.staffId);
      if (req.state && !Q_STATE.has(req.state))
        throw coded.invalidArgument("workforce_invalid_argument", "unknown state");
      if (req.kind && !Q_KIND.has(req.kind))
        throw coded.invalidArgument("workforce_invalid_argument", "unknown kind");
      const from = queryDate(req.from, "from");
      const to = queryDate(req.to, "to");
      const cursor = readCursor(req.cursor, "workforceLeave");
      const limit = limitOf(req.limit);
      return withTenant(await getOrm(), who.a, async (em) => {
        const rows = await em.find(
          LeaveRequestRow,
          {
            ...(staffId ? { staffId: staffId as never } : {}),
            ...(req.state ? { state: req.state } : {}),
            ...(req.kind ? { kind: req.kind } : {}),
            ...(from ? { toDate: { $gte: from } } : {}),
            ...(to ? { fromDate: { $lte: to } } : {}),
            ...(cursor
              ? {
                  $or: [
                    { createdAt: { $lt: cursor.at } },
                    { createdAt: cursor.at, id: { $lt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id as string }));
        // A sick-leave reason is for the person and the managers: a view-only holder sees none.
        const seesNotes = can(who.a, "workforce.manage", null);
        return {
          items: page.rows.map((r) => {
            const w = leaveWire(r);
            return seesNotes || r.staffId === who.a.userID
              ? w
              : { ...w, note: null, decisionNote: null };
          }),
          nextCursor: page.nextCursor,
        };
      });
    }),
);

// --- leave: decide and cancel ---------------------------------------------------------------------

interface DecideLeaveRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** Shown to the person who asked (up to 500 characters). Never in the audit. */
  note?: string | null;
}

/** Whether the caller is the academy's only `workforce.manage` holder (the self-decision rule). */
async function soleManager(a: Caller): Promise<boolean> {
  const { userIds } = await iam.effectiveHolders({ permission: "workforce.manage" });
  return !userIds.some((u) => u !== a.userID);
}

async function decideLeave(
  req: DecideLeaveRequest,
  to: "approved" | "declined",
): Promise<LeaveWire> {
  const a = managerCaller(true);
  await assertModuleOn(a);
  checkId("workforceLeave", req.id);
  const decisionNote = noteOf(req.note, "note");
  const orm = await getOrm();
  return idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: `leave:${to}:${req.id}`,
      key: req.idempotencyKey,
    },
    async () => {
      // Nobody decides their own request, unless they are the only manager (audited).
      const first = await withTenant(orm, a, (em) =>
        em.findOne(LeaveRequestRow, { id: req.id as never }),
      );
      if (!first) throw leaveNotFound();
      // The staff member's own node (ACA-2649): the caller manages their branch, or the academy;
      // a request of someone the caller doesn't manage is not found. With the person erased,
      // only the academy root decides.
      await assertStaffWrite(
        a,
        "workforce.manage",
        first.staffId ? String(first.staffId) : "",
        leaveNotFound,
      );
      const selfDecided = first.staffId === a.userID;
      if (selfDecided && !(await soleManager(a)))
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "you can't decide your own leave request",
        );
      const now = new Date();
      const out = await withTenant(orm, a, async (em) => {
        const row = await em.findOne(
          LeaveRequestRow,
          { id: req.id as never },
          { lockMode: LockMode.PESSIMISTIC_WRITE },
        );
        if (!row) throw leaveNotFound();
        if (row.state !== "requested")
          throw coded.aborted("workforce_leave_closed", `that request is already ${row.state}`);
        // The balance may have moved since it was asked: approval re-checks it, under the same
        // per-person lock as a request, so two approvals can't both spend the last days.
        if (to === "approved" && row.kind === "annual" && row.staffId) {
          await lockPerson(em, a.tenantID, `leave:${row.staffId}`);
          await annualBalance(em, row.staffId as string, row, row.id as string);
        }
        row.state = to;
        row.decidedBy = a.userID as never;
        row.decidedAt = now;
        row.decisionNote = decisionNote;
        row.updatedAt = now;
        await em.flush();
        return leaveWire(row);
      });
      await recordAudit(a, a.tenantID, {
        action: to === "approved" ? "workforce_leave.approved" : "workforce_leave.declined",
        scopePath: auditScopePath(a),
        target: { type: "workforce_leave", id: out.id },
        changes: [
          { field: "state", before: "requested", after: to, class: "internal" },
          { field: "staffId", after: out.staffId, class: "internal" },
          { field: "kind", after: out.kind, class: kindClass(out.kind) },
          { field: "days", after: out.days, class: "internal" },
          ...(selfDecided
            ? [{ field: "selfDecided", after: true, class: "internal" as const }]
            : []),
        ],
        idempotencyKey: req.idempotencyKey,
      });
      return out;
    },
  );
}

export const approveLeave = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/leave/:id/approve",
  },
  async (req: DecideLeaveRequest): Promise<LeaveWire> =>
    guarded(() => decideLeave(req, "approved")),
);

export const declineLeave = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/leave/:id/decline",
  },
  async (req: DecideLeaveRequest): Promise<LeaveWire> =>
    guarded(() => decideLeave(req, "declined")),
);

export const cancelLeave = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/leave/:id/cancel",
  },
  async (req: { id: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<LeaveWire> =>
    guarded(async () => {
      // The person is the caller: someone else's request is not found.
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforceLeave", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `leave:cancel:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          // The academy's date matters only for approved leave: read it (outside the transaction) then.
          const peek = await withTenant(orm, a, (em) =>
            em.findOne(LeaveRequestRow, { id: req.id as never, staffId: staffId as never }),
          );
          if (!peek) throw leaveNotFound();
          const today =
            peek.state === "approved" ? localDateOf(new Date(), await academyTimeZone()) : null;
          const now = new Date();
          const done = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(
              LeaveRequestRow,
              { id: req.id as never, staffId: staffId as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!row) throw leaveNotFound();
            if (row.state === "cancelled")
              return { changed: false, was: row.state, wire: leaveWire(row) };
            if (row.state === "declined")
              throw coded.aborted("workforce_leave_closed", "that request was already declined");
            const was = row.state;
            // Approved leave can be withdrawn only before it starts.
            if (was === "approved" && today === null)
              throw coded.aborted("workforce_leave_closed", "that request changed, reload it");
            if (was === "approved" && today !== null && row.fromDate <= today)
              throw coded.failedPrecondition(
                "workforce_leave_closed",
                "approved leave can only be cancelled before it starts",
              );
            row.state = "cancelled";
            row.updatedAt = now;
            await em.flush();
            return { changed: true, was, wire: leaveWire(row) };
          });
          if (done.changed)
            await recordAudit(a, a.tenantID, {
              action: "workforce_leave.cancelled",
              scopePath: auditScopePath(a),
              target: { type: "workforce_leave", id: done.wire.id },
              changes: [
                { field: "state", before: done.was, after: "cancelled", class: "internal" },
                { field: "kind", after: done.wire.kind, class: kindClass(done.wire.kind) },
                { field: "days", after: done.wire.days, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);

// --- balances -------------------------------------------------------------------------------------

interface SetBalanceRequest {
  /** The staff member (`usr_…`). */
  staffId: string;
  idempotencyKey: Header<"Idempotency-Key">;
  year: number;
  /** annual | sick | unpaid | other */
  kind: LeaveKind;
  entitledDays: number;
}

/** The approved requests' days of each (staff, year, kind) among `rows`, one read. */
async function usedFor(em: Em, rows: readonly { staffId: unknown; year: number; kind: string }[]) {
  const staff = [...new Set(rows.map((r) => r.staffId as string))];
  if (staff.length === 0) return () => 0;
  const years = rows.map((r) => r.year);
  const approved = await em.find(LeaveRequestRow, {
    staffId: { $in: staff as never[] },
    state: "approved",
    fromDate: { $lte: `${Math.max(...years)}-12-31` },
    toDate: { $gte: `${Math.min(...years)}-01-01` },
  });
  const by = new Map<string, LeaveSpan[]>();
  for (const r of approved)
    by.set(r.staffId as string, [...(by.get(r.staffId as string) ?? []), spanOf(r)]);
  return (r: { staffId: unknown; year: number; kind: string }) =>
    usedDays(by.get(r.staffId as string) ?? [], r.year, r.kind as LeaveKind);
}

export const setLeaveBalance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/workforce/leave-balances/:staffId",
  },
  async (req: SetBalanceRequest): Promise<LeaveBalanceWire> =>
    guarded(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("user", req.staffId);
      const set = parseBalance(req.year, req.kind, req.entitledDays);
      // Only someone who holds a staff role in this academy now has an entitlement.
      const staffNotFound = () =>
        coded.notFound("workforce_staff_not_found", "staff member not found");
      if (!(await iam.activeStaff({ userIds: [req.staffId] })).userIds.includes(req.staffId))
        throw staffNotFound();
      // On the staff member's own node (ACA-2649): their branch, or the academy.
      await assertStaffWrite(a, "workforce.manage", req.staffId, staffNotFound);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `balance:${req.staffId}:${set.year}:${set.kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const done = await withTenant(await getOrm(), a, async (em) => {
            // The same per-person lock as a request or an approval: a first-time set can't race
            // another into the unique key, and an approval sees the entitlement as just saved.
            await lockPerson(em, a.tenantID, `leave:${req.staffId}`);
            let row = await em.findOne(LeaveBalanceRow, {
              staffId: req.staffId as never,
              year: set.year,
              kind: set.kind,
            });
            const before = row?.entitledDays ?? null;
            if (row) {
              row.entitledDays = set.entitledDays;
              row.setBy = a.userID as never;
              row.updatedAt = now;
            } else
              row = em.create(LeaveBalanceRow, {
                id: newPublicId("workforceLeaveBalance") as never,
                tenantId: a.tenantID as never,
                staffId: req.staffId as never,
                year: set.year,
                kind: set.kind,
                entitledDays: set.entitledDays,
                setBy: a.userID as never,
                createdAt: now,
                updatedAt: now,
              });
            await em.flush();
            const used = (await usedFor(em, [row]))(row);
            return { before, id: row.id as string, wire: leaveBalanceWire(row, used) };
          });
          if (done.before !== set.entitledDays)
            await recordAudit(a, a.tenantID, {
              action: "workforce_leave_balance.set",
              scopePath: auditScopePath(a),
              target: { type: "workforce_leave_balance", id: done.id },
              changes: [
                { field: "staffId", after: req.staffId, class: "internal" },
                { field: "year", after: set.year, class: "internal" },
                { field: "kind", after: set.kind, class: "internal" },
                {
                  field: "entitledDays",
                  before: done.before,
                  after: set.entitledDays,
                  class: "internal",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return done.wire;
        },
      );
    }),
);

interface ListBalancesRequest {
  /** Another person's balances (`usr_…`): only with `workforce.view` / `workforce.manage`. */
  staffId?: Query<string>;
  year?: Query<number>;
  /** annual | sick | unpaid | other */
  kind?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listLeaveBalances = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/leave-balances" },
  async (req: ListBalancesRequest): Promise<Page<LeaveBalanceWire>> =>
    guarded(async () => {
      const who = readerCaller();
      await assertModuleOn(who.a);
      const staffId = whose(who, req.staffId);
      if (
        req.year !== undefined &&
        !(Number.isInteger(req.year) && req.year >= 2000 && req.year <= 2100)
      )
        throw coded.invalidArgument(
          "workforce_invalid_argument",
          "year is a whole year from 2000 to 2100",
        );
      if (req.kind && !Q_KIND.has(req.kind))
        throw coded.invalidArgument("workforce_invalid_argument", "unknown kind");
      const cursor = readCursor(req.cursor, "workforceLeaveBalance");
      const limit = limitOf(req.limit);
      return withTenant(await getOrm(), who.a, async (em) => {
        const rows = await em.find(
          LeaveBalanceRow,
          {
            staffId: staffId ? (staffId as never) : { $ne: null },
            ...(req.year !== undefined ? { year: req.year } : {}),
            ...(req.kind ? { kind: req.kind } : {}),
            ...(cursor
              ? {
                  $or: [
                    { createdAt: { $lt: cursor.at } },
                    { createdAt: cursor.at, id: { $lt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id as string }));
        const used = await usedFor(em, page.rows);
        return {
          items: page.rows.map((r) => leaveBalanceWire(r, used(r))),
          nextCursor: page.nextCursor,
        };
      });
    }),
);
