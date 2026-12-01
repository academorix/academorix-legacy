import { withTenant } from "@academorix/db";
import { localDateOf } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";

import type { WorkforceTaskState } from "../../../../../../platform/service-kit/contracts/workforce";
import { guard } from "../../../../../../platform/service-kit/errors";
import { assertModuleOn, inReach, loadVenueReach, managerCaller } from "./authz.function";
import { LeaveRequestRow, ShiftRow, SwapRow, TaskRow } from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import {
  hoursToPay as hoursOf,
  insightOf,
  type HoursLine,
  type HoursTotals,
  type InsightNumbers,
} from "./rules-insight";
import { groupChecklists, type ChecklistKind } from "./rules-task-templates";
import { buildTimesheets, checkRange, readWindow } from "./rules-timesheet";
import { loadSheetData, narrowSheetData } from "./api-timesheet";
import { academyTimeZone } from "./venues.function";

/*
 * The workforce insight and hours to pay (ACA-937, R1-113): read-only, nothing stored. Both are for
 * managers and viewers (`workforce.manage` / `workforce.view`), narrowed by venue reach as the rota and
 * the clock log are. Pure numbers in `rules-insight.ts`; the hours are the timesheets paired from the
 * clock on every read (`rules-timesheet.ts`).
 *
 *   GET /workforce/insight         the overview of a range: shifts, tasks, checklists, hours, requests
 *   GET /workforce/hours-to-pay    worked, planned and overtime minutes per person for a pay period
 *
 * HOURS ONLY. No rate, amount or currency is read or answered here: pay stays in services/money/finance,
 * which reads the same hours through the internal `timesheets` contract call. No name, note or reason
 * is in either answer; people are user ids.
 */

interface RangeRequest {
  /** First local date (YYYY-MM-DD), inclusive. */
  from: Query<string>;
  /** Last local date (YYYY-MM-DD), inclusive; at most 62 days after `from`. */
  to: Query<string>;
}

interface InsightResponse extends InsightNumbers {
  from: string;
  to: string;
  /** The academy's IANA time zone the dates are in. */
  timeZone: string;
}

export const workforceInsight = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/insight" },
  async (req: RangeRequest): Promise<InsightResponse> =>
    guard(async () => {
      const a = managerCaller(false);
      await assertModuleOn(a);
      const range = checkRange(req.from, req.to);
      const window = readWindow(range.from, range.to);
      const reach = await loadVenueReach(a, ["workforce.view", "workforce.manage"]);
      const timeZone = await academyTimeZone();
      const now = new Date();
      return withTenant(await getOrm(), a, async (em) => {
        const shiftRows = (
          await em.find(ShiftRow, { startsAt: { $gte: window.start, $lt: window.end } })
        ).filter((s) => inReach(reach, s.venueId as string));
        const taskRows = await em.find(TaskRow, {
          dueOn: { $gte: range.from, $lte: range.to },
        } as never);
        const taskShiftIds = [
          ...new Set(taskRows.flatMap((t) => (t.shiftId ? [t.shiftId as string] : []))),
        ];
        const venueOf = new Map(shiftRows.map((s) => [s.id as string, s.venueId as string]));
        const missing = taskShiftIds.filter((id) => !venueOf.has(id));
        if (missing.length)
          for (const s of await em.find(ShiftRow, { id: { $in: missing as never[] } }))
            venueOf.set(s.id as string, s.venueId as string);
        // A task with no shift is staff-level and is not narrowed (as in the task list).
        const tasks = taskRows.filter(
          (t) => t.shiftId === null || inReach(reach, venueOf.get(t.shiftId as string) ?? null),
        );
        const checklists = groupChecklists(
          tasks.map((t) => ({
            id: t.id as string,
            shiftId: (t.shiftId as string | null) ?? null,
            templateId: (t.templateId as string | null) ?? null,
            checklist: (t.checklist ?? null) as ChecklistKind | null,
            position: t.position ?? null,
            state: t.state as WorkforceTaskState,
          })),
        );
        const sheet = narrowSheetData(await loadSheetData(em, window, null), reach, a.userID);
        const sheets = buildTimesheets({
          ...range,
          timeZone,
          now,
          events: sheet.events,
          shifts: sheet.shifts,
          assignments: sheet.assignments,
          staffIds: null,
        });
        const pendingLeave = await em.count(LeaveRequestRow, { state: "requested" } as never);
        const swaps = await em.find(SwapRow, { state: { $in: ["asked", "accepted"] } } as never);
        let pendingSwaps = swaps.length;
        if (reach !== null && swaps.length) {
          const ids = [...new Set(swaps.map((s) => s.shiftId as string))].filter(
            (id) => !venueOf.has(id),
          );
          if (ids.length)
            for (const s of await em.find(ShiftRow, { id: { $in: ids as never[] } }))
              venueOf.set(s.id as string, s.venueId as string);
          pendingSwaps = swaps.filter((s) =>
            inReach(reach, venueOf.get(s.shiftId as string) ?? null),
          ).length;
        }
        return {
          from: range.from,
          to: range.to,
          timeZone,
          ...insightOf({
            today: localDateOf(now, timeZone),
            shifts: shiftRows.map((s) => ({
              status: s.status,
              startsAt: s.startsAt,
              endsAt: s.endsAt,
            })),
            tasks: tasks.map((t) => ({ state: t.state as WorkforceTaskState, dueOn: t.dueOn })),
            checklists,
            sheets,
            pendingLeave,
            pendingSwaps,
          }),
        };
      });
    }),
);

interface HoursToPayResponse {
  from: string;
  to: string;
  /** The academy's IANA time zone the dates are in. */
  timeZone: string;
  /** One line per person with an entry in the range, the most worked first. Minutes only. */
  people: HoursLine[];
  totals: HoursTotals;
}

export const hoursToPay = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/hours-to-pay" },
  async (req: RangeRequest): Promise<HoursToPayResponse> =>
    guard(async () => {
      const a = managerCaller(false);
      await assertModuleOn(a);
      const range = checkRange(req.from, req.to);
      const reach = await loadVenueReach(a, ["workforce.view", "workforce.manage"]);
      const timeZone = await academyTimeZone();
      const now = new Date();
      const data = await withTenant(await getOrm(), a, (em) =>
        loadSheetData(em, readWindow(range.from, range.to), null),
      );
      const seen = narrowSheetData(data, reach, a.userID);
      const out = hoursOf(
        buildTimesheets({
          ...range,
          timeZone,
          now,
          events: seen.events,
          shifts: seen.shifts,
          assignments: seen.assignments,
          staffIds: null,
        }),
      );
      return { from: range.from, to: range.to, timeZone, ...out };
    }),
);
