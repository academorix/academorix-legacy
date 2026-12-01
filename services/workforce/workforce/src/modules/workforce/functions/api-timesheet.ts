import { withTenant } from "@academorix/db";
import { parseIsoDateTime } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import {
  WORKFORCE_CONTRACT_VERSION,
  type WorkforceDutyWire,
  type WorkforceOnDutyRequest,
  type WorkforceOnDutyResponse,
  type WorkforceTimesheetsRequest,
  type WorkforceTimesheetsResponse,
  type WorkforceTimesheetWire,
} from "../../../../../../platform/service-kit/contracts/workforce";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import {
  assertModuleOn,
  checkId,
  inReach,
  loadVenueReach,
  moduleOn,
  readerCaller,
  type Caller,
  type VenueReach,
} from "./authz.function";
import { AssignmentRow, ClockEventRow, ShiftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import {
  buildTimesheets,
  checkMargin,
  checkRange,
  dutiesAt,
  isClockedIn,
  readWindow,
  type SheetAssignment,
  type SheetEvent,
  type SheetShift,
} from "./rules-timesheet";
import { academyTimeZone } from "./venues.function";

/*
 * Timesheets and the on-duty read (ACA-1339, the workforce contract `services/platform/service-kit/contracts/workforce.ts`).
 * A timesheet is paired from the append-only clock every time it is read (`rules-timesheet.ts`); nothing
 * is stored. Hours only: pay, rates and amounts stay in money/finance.
 *
 *   GET  /workforce/timesheet               readTimesheet   self (own) or view / manage (anyone, venue reach)
 *   POST /internal/workforce/timesheets     timesheets      internal, for finance payroll (finance authorises)
 *   POST /internal/workforce/on-duty        onDuty          internal, for care/safety and the inspection handshake
 *
 * The internal calls carry the calling service's AuthData (tenant from it, never from the body) and answer
 * `moduleOn: false` with nothing else while the academy has the module off. No coordinate, distance,
 * note or reason is read into a timesheet.
 */

/** The most clock events one timesheet read pairs; a longer range or more staff is refused. */
export const TIMESHEET_MAX_EVENTS = 20_000;
const STAFF_IDS_MAX = 500;

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

export interface SheetData {
  events: SheetEvent[];
  shifts: Map<string, SheetShift & { venueId: string }>;
  assignments: SheetAssignment[];
}

/** The clock events, shifts and live assignments a range needs (people limited to `staff` when given). */
export async function loadSheetData(
  em: Em,
  window: { start: Date; end: Date },
  staff: readonly string[] | null,
): Promise<SheetData> {
  const who = staff ? { staffId: { $in: staff as never[] } } : { staffId: { $ne: null } };
  const rows = await em.find(
    ClockEventRow,
    { ...who, at: { $gte: window.start, $lt: window.end } } as never,
    { orderBy: [{ at: "asc" }, { id: "asc" }], limit: TIMESHEET_MAX_EVENTS + 1 },
  );
  if (rows.length > TIMESHEET_MAX_EVENTS)
    throw coded.invalidArgument(
      "workforce_invalid_window",
      "too many clock events for one timesheet: ask for fewer days or fewer people",
    );
  const shiftRows = await em.find(ShiftRow, {
    startsAt: { $lt: window.end },
    endsAt: { $gt: window.start },
    status: { $ne: "cancelled" },
  });
  const shifts = new Map<string, SheetShift & { venueId: string }>();
  const put = (s: (typeof shiftRows)[number]): void => {
    shifts.set(s.id as string, {
      id: s.id as string,
      venueId: s.venueId as string,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      offSite: s.offSite,
      remoteAllowed: s.remoteAllowed,
    });
  };
  for (const s of shiftRows) put(s);
  const live = [...shifts.keys()];
  // An event may name a shift outside the window or since cancelled: read those too (for its length).
  const named = [...new Set(rows.flatMap((r) => (r.shiftId ? [r.shiftId as string] : [])))].filter(
    (id) => !shifts.has(id),
  );
  if (named.length)
    for (const s of await em.find(ShiftRow, { id: { $in: named as never[] } })) put(s);
  const assignments = live.length
    ? (
        await em.find(AssignmentRow, {
          shiftId: { $in: live as never[] },
          status: { $ne: "released" },
          staffId: staff ? { $in: staff as never[] } : { $ne: null },
        } as never)
      ).map((r) => ({ staffId: r.staffId as string, shiftId: r.shiftId as string }))
    : [];
  return {
    events: rows.map((r) => ({
      id: r.id as string,
      staffId: r.staffId as string,
      shiftId: (r.shiftId as string | null) ?? null,
      kind: r.kind,
      method: r.method,
      at: r.at,
      atVenue: r.atVenue ?? null,
      flags: [...r.flags],
    })),
    shifts,
    assignments,
  };
}

/** Keeps what a narrowed venue reach may see: own rows always; others by their shift's venue. */
export function narrowSheetData(data: SheetData, reach: VenueReach, self: string): SheetData {
  if (reach === null) return data;
  const venueOf = (shiftId: string | null): string | null =>
    shiftId ? (data.shifts.get(shiftId)?.venueId ?? null) : null;
  return {
    events: data.events.filter((e) => e.staffId === self || inReach(reach, venueOf(e.shiftId))),
    shifts: data.shifts,
    assignments: data.assignments.filter(
      (a) => a.staffId === self || inReach(reach, venueOf(a.shiftId)),
    ),
  };
}

// --- members' read ---------------------------------------------------------------------------------

interface ReadTimesheetRequest {
  /** First local date (YYYY-MM-DD), inclusive. */
  from: Query<string>;
  /** Last local date (YYYY-MM-DD), inclusive; at most 62 days after `from`. */
  to: Query<string>;
  /** One staff member (`usr_…`); only for `workforce.view` / `workforce.manage` holders. */
  staffId?: Query<string>;
}

interface ReadTimesheetResponse {
  /** The academy's IANA time zone the dates are in. */
  timeZone: string;
  sheets: WorkforceTimesheetWire[];
}

export const readTimesheet = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/timesheet" },
  async (req: ReadTimesheetRequest): Promise<ReadTimesheetResponse> =>
    guard(async () => {
      const { a, staffId: self, all } = readerCaller();
      await assertModuleOn(a);
      const range = checkRange(req.from, req.to);
      if (req.staffId) checkId("user", req.staffId);
      if (!all && req.staffId && req.staffId !== self)
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "missing permission workforce.view",
        );
      const staff = all ? (req.staffId ?? null) : self;
      const reach = all ? await loadVenueReach(a, ["workforce.view", "workforce.manage"]) : null;
      const timeZone = await academyTimeZone();
      const now = new Date();
      const data = await withTenant(await getOrm(), a, (em) =>
        loadSheetData(em, readWindow(range.from, range.to), staff ? [staff] : null),
      );
      const seen = narrowSheetData(data, reach, self);
      return {
        timeZone,
        sheets: buildTimesheets({
          ...range,
          timeZone,
          now,
          events: seen.events,
          shifts: seen.shifts,
          assignments: seen.assignments,
          staffIds: staff ? new Set([staff]) : null,
        }),
      };
    }),
);

// --- the contract: finance's hours --------------------------------------------------------------

export const timesheets = api(
  { expose: false, auth: true, method: "POST", path: "/internal/workforce/timesheets" },
  async (req: WorkforceTimesheetsRequest): Promise<WorkforceTimesheetsResponse> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      const range = checkRange(req.from, req.to);
      const staff = req.staffIds ? [...new Set(req.staffIds)] : null;
      if (staff && staff.length > STAFF_IDS_MAX)
        throw coded.invalidArgument(
          "workforce_invalid_argument",
          `at most ${STAFF_IDS_MAX} staff ids`,
        );
      for (const id of staff ?? []) checkId("user", id);
      if (!(await moduleOn(a)))
        return { version: WORKFORCE_CONTRACT_VERSION, moduleOn: false, timeZone: "", sheets: [] };
      const timeZone = await academyTimeZone();
      const now = new Date();
      const data = await withTenant(await getOrm(), a, (em) =>
        loadSheetData(em, readWindow(range.from, range.to), staff),
      );
      return {
        version: WORKFORCE_CONTRACT_VERSION,
        moduleOn: true,
        timeZone,
        sheets: buildTimesheets({
          ...range,
          timeZone,
          now,
          events: data.events,
          shifts: data.shifts,
          assignments: data.assignments,
          staffIds: staff ? new Set(staff) : null,
        }),
      };
    }),
);

// --- the contract: rota and clock ------------------------------------------------------------------

export const onDuty = api(
  { expose: false, auth: true, method: "POST", path: "/internal/workforce/on-duty" },
  async (req: WorkforceOnDutyRequest): Promise<WorkforceOnDutyResponse> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      checkId("user", req.staffId);
      if (req.venueId) checkId("resource", req.venueId);
      const at = req.at ? new Date(parseIsoDateTime(req.at, "at")) : new Date();
      const before = checkMargin(req.beforeMinutes, "beforeMinutes");
      const after = checkMargin(req.afterMinutes, "afterMinutes");
      if (!(await moduleOn(a)))
        return {
          version: WORKFORCE_CONTRACT_VERSION,
          moduleOn: false,
          onDuty: false,
          clockedIn: false,
          duties: [],
        };
      const lo = new Date(at.getTime() - after * 60_000);
      const hi = new Date(at.getTime() + before * 60_000);
      return withTenant(await getOrm(), a, async (em) => {
        const mine = await em.find(AssignmentRow, {
          staffId: req.staffId as never,
          status: { $ne: "released" },
        });
        const statusOf = new Map(mine.map((m) => [m.shiftId as string, m]));
        const shifts = mine.length
          ? await em.find(ShiftRow, {
              id: { $in: [...statusOf.keys()] as never[] },
              status: { $ne: "cancelled" },
              startsAt: { $lte: hi },
              endsAt: { $gt: lo },
            })
          : [];
        const duties: WorkforceDutyWire[] = shifts.map((s) => {
          const m = statusOf.get(s.id as string)!;
          return {
            shiftId: s.id as string,
            assignmentId: m.id as string,
            venueId: s.venueId as string,
            role: s.role,
            startsAt: s.startsAt.toISOString(),
            endsAt: s.endsAt.toISOString(),
            status: m.status === "confirmed" ? "confirmed" : "assigned",
            offSite: s.offSite,
            remoteAllowed: s.remoteAllowed,
          };
        });
        const holding = dutiesAt(duties, at, before, after, req.venueId);
        const last = await em.findOne(
          ClockEventRow,
          { staffId: req.staffId as never, at: { $lte: at } },
          { orderBy: [{ at: "desc" }, { id: "desc" }] },
        );
        return {
          version: WORKFORCE_CONTRACT_VERSION,
          moduleOn: true,
          onDuty: holding.length > 0,
          clockedIn: isClockedIn(last?.kind ?? null),
          duties: holding,
        };
      });
    }),
);
