import { withTenant } from "@academorix/db";
import { localDateOf, parseIsoDate, zonedWallToUtc } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";
import { safety } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import {
  assertModuleOn,
  inReach,
  loadVenueReach,
  managerCaller,
  type Caller,
  type VenueReach,
} from "../functions/authz.function";
import {
  AssignmentRow,
  ClockEventRow,
  ShiftRow,
  SwapRow,
  type ShiftEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { countDays } from "../functions/rules.function";
import {
  periodBoard,
  todayBoard,
  type CoverFacts,
  type InsightClock,
  type InsightShift,
  type PeriodBoard,
  type TodayBoard,
} from "../functions/rules-insight-board.function";
import { workforceSettings } from "../listeners/settings-read.listener";
import { readAcademy } from "../functions/venues.function";

/*
 * Workforce insight board (W13, ACA-1358): the manager's board for today and for a period. Read only; nothing here writes, audits
 * or publishes. `workforce.view` or `workforce.manage`, the module must be on, and a branch manager's narrowed venue reach (setting
 * `workforce.rota.branchManagersSeeAll`) cuts the board to their venues. Ids, counts and whole minutes only: no name, no place, no
 * note (the screen resolves names it may already show, the way the rota does).
 *
 *   GET /workforce/insight/today    date? (academy-local, default today): who is in by venue, who is late, shifts nobody holds,
 *                                   whether a first aider and a safeguarding lead are on site, minutes worked so far against
 *                                   the day's plan
 *   GET /workforce/insight/period   from, to (academy-local dates, at most 92 days): hours against the plan, punctuality, cover
 *                                   and swaps asked and filled, empty shifts, credentials about to lapse
 *
 * The cover facts (first aid, safeguarding lead, lapsing credentials) are asked from safety's internal `staffCover` in batches;
 * when it does not answer the board still comes, with `coverChecked: false` and the cover answers null. A period (or a day) that
 * holds more rows than the read cap says `truncated: true` rather than quietly counting part of it.
 */

const DAY_MS = 86_400_000;
const PERIOD_MAX_DAYS = 92;
const ROW_CAP = 10_000;
const COVER_BATCH = 500;
const CHUNK = 1000;

const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const startOfDay = (date: string, timeZone: string): Date =>
  zonedWallToUtc(`${date}T00:00`, timeZone);

export interface InsightTodayWire {
  /** The academy-local date the board is for. */
  date: string;
  timeZone: string;
  /** The instant the board was worked out at. */
  asOf: string;
  /** False when safety did not answer: the cover answers are null. */
  coverChecked: boolean;
  /** True when the day held more shifts or events than the read cap, so the figures are partial. */
  truncated: boolean;
  board: TodayBoard;
}

export interface InsightPeriodWire {
  from: string;
  to: string;
  timeZone: string;
  coverChecked: boolean;
  /** True when the period held more shifts or events than the read cap, so the figures are partial. */
  truncated: boolean;
  board: PeriodBoard;
}

const shiftOf = (s: ShiftEntity): InsightShift => ({
  id: s.id as string,
  venueId: s.venueId as string,
  startsAt: s.startsAt,
  endsAt: s.endsAt,
  status: s.status as InsightShift["status"],
});

/** Cover facts by staff id, or null when safety could not be asked. */
async function coverOf(staffIds: readonly string[]): Promise<Map<string, CoverFacts> | null> {
  const out = new Map<string, CoverFacts>();
  try {
    for (let i = 0; i < staffIds.length; i += COVER_BATCH) {
      const { staff } = await safety.staffCover({ userIds: staffIds.slice(i, i + COVER_BATCH) });
      for (const s of staff)
        out.set(s.userId, {
          firstAid: s.firstAid,
          safeguardingLead: s.safeguardingLead,
          lapsing: s.lapsing,
        });
    }
    return out;
  } catch {
    return null;
  }
}

const clockOf = (e: {
  staffId: unknown;
  shiftId: unknown;
  kind: string;
  at: Date;
  flags: string[];
}): InsightClock | null =>
  e.staffId
    ? {
        staffId: e.staffId as string,
        shiftId: (e.shiftId as string | null) ?? null,
        kind: e.kind === "out" ? "out" : "in",
        at: e.at,
        flags: e.flags,
      }
    : null;

interface WindowRead {
  shifts: InsightShift[];
  assignments: { shiftId: string; staffId: string }[];
  swaps: { state: string; createdAt: Date }[];
  clocks: InsightClock[];
  truncated: boolean;
}

/**
 * Shifts that touch [start, end) inside the caller's reach, their live assignments, the swaps on them (when asked) and the
 * clock events in the window. A narrowed reach sees events of shifts at its venues; an event with no shift only with the
 * whole academy.
 */
async function readWindow(
  a: Caller,
  reach: VenueReach,
  start: Date,
  end: Date,
  opts: { swaps: boolean; startsInside: boolean },
): Promise<WindowRead> {
  return withTenant(await getOrm(), a, async (em) => {
    const all = await em.find(
      ShiftRow,
      opts.startsInside
        ? { status: { $ne: "cancelled" }, startsAt: { $gte: start, $lt: end } }
        : { status: { $ne: "cancelled" }, startsAt: { $lt: end }, endsAt: { $gt: start } },
      { orderBy: { startsAt: "asc" }, limit: ROW_CAP + 1 },
    );
    const rows = all.slice(0, ROW_CAP).filter((s) => inReach(reach, s.venueId as string));
    const ids = rows.map((s) => s.id as string);
    const assignments: WindowRead["assignments"] = [];
    const swaps: WindowRead["swaps"] = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK) as never[];
      for (const r of await em.find(AssignmentRow, {
        shiftId: { $in: chunk },
        status: { $ne: "released" },
      }))
        if (r.staffId)
          assignments.push({ shiftId: r.shiftId as string, staffId: r.staffId as string });
      if (opts.swaps)
        for (const s of await em.find(SwapRow, { shiftId: { $in: chunk } }))
          swaps.push({ state: s.state, createdAt: s.createdAt });
    }
    const inScope = new Set(ids);
    const eventRows = await em.find(
      ClockEventRow,
      { at: { $gte: start, $lt: end } },
      { orderBy: { at: "asc" }, limit: ROW_CAP + 1 },
    );
    const clocks = eventRows.slice(0, ROW_CAP).flatMap((e) => {
      const c = clockOf(e);
      if (!c || (c.shiftId ? !inScope.has(c.shiftId) : reach !== null)) return [];
      return [c];
    });
    return {
      shifts: rows.map(shiftOf),
      assignments,
      swaps,
      clocks,
      truncated: all.length > ROW_CAP || eventRows.length > ROW_CAP,
    };
  });
}

export const insightToday = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/insight/today" },
  async (req: { date?: Query<string> }): Promise<InsightTodayWire> =>
    guard(async () => {
      const a = managerCaller(false);
      await assertModuleOn(a);
      const [academy, settings, reach] = await Promise.all([
        readAcademy(),
        workforceSettings(a.tenantID),
        loadVenueReach(a, ["workforce.view", "workforce.manage"]),
      ]);
      const tz = academy.timeZone;
      const asOf = new Date();
      const date = req.date ? parseIsoDate(req.date, "date") : localDateOf(asOf, tz);
      const start = startOfDay(date, tz);
      const end = startOfDay(addDays(date, 1), tz);
      // A day gone is read as finished, a day to come as not started.
      const now = new Date(Math.min(Math.max(asOf.getTime(), start.getTime()), end.getTime()));

      const data = await readWindow(a, reach, start, end, { swaps: false, startsInside: false });
      const people = [
        ...new Set([
          ...data.assignments.map((x) => x.staffId),
          ...data.clocks.map((c) => c.staffId),
        ]),
      ];
      const cover = await coverOf(people);
      return {
        date,
        timeZone: tz,
        asOf: asOf.toISOString(),
        coverChecked: cover !== null,
        truncated: data.truncated,
        board: todayBoard({
          now,
          shifts: data.shifts,
          assignments: data.assignments,
          clocks: data.clocks,
          graceMinutes: settings.graceMinutes,
          cover,
        }),
      };
    }),
);

export const insightPeriod = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/insight/period" },
  async (req: { from: Query<string>; to: Query<string> }): Promise<InsightPeriodWire> =>
    guard(async () => {
      const a = managerCaller(false);
      await assertModuleOn(a);
      const from = parseIsoDate(req.from, "from");
      const to = parseIsoDate(req.to, "to");
      if (countDays(from, to) > PERIOD_MAX_DAYS)
        throw coded.invalidArgument(
          "workforce_invalid_window",
          `a period is at most ${PERIOD_MAX_DAYS} days`,
        );
      const [academy, reach] = await Promise.all([
        readAcademy(),
        loadVenueReach(a, ["workforce.view", "workforce.manage"]),
      ]);
      const tz = academy.timeZone;
      const start = startOfDay(from, tz);
      const end = startOfDay(addDays(to, 1), tz);

      const data = await readWindow(a, reach, start, end, { swaps: true, startsInside: true });
      const cover = await coverOf([...new Set(data.assignments.map((x) => x.staffId))]);
      return {
        from,
        to,
        timeZone: tz,
        coverChecked: cover !== null,
        truncated: data.truncated,
        board: periodBoard({
          shifts: data.shifts,
          assignments: data.assignments,
          clocks: data.clocks,
          swaps: data.swaps,
          cover,
        }),
      };
    }),
);
