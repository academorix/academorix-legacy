import type { BoardSession, ScheduleBoard } from "@academorix/api";
import {
  detectConflicts,
  parseLocal,
  previewMove,
  utcToLocal,
  zonedWallToUtc,
  type ConflictContext,
  type Id,
  type LocalDateTime,
  type MovePreview,
  type ScheduleSlot,
} from "@academorix/domain";
import { formatInZone, formatZoneName } from "../datetime";
import { type CalendarDate, CalendarDateTime } from "@internationalized/date";

/*
 * The Agenda works in floating wall time (CalendarDateTime); the API in UTC instants.
 * Every conversion goes through the academy's zone (board.timeZone), so the grid shows
 * academy time wherever the browser is and DST is handled by the domain helpers.
 */

export function toWall(iso: string, timeZone: string): CalendarDateTime {
  const w = parseLocal(utcToLocal(iso, timeZone));
  return new CalendarDateTime(w.year, w.month, w.day, w.hour, w.minute);
}

export function wallToLocal(
  dt: CalendarDateTime | CalendarDate,
  hour = 0,
  minute = 0,
): LocalDateTime {
  const h = "hour" in dt ? dt.hour : hour;
  const m = "minute" in dt ? dt.minute : minute;
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(dt.year, 4)}-${p(dt.month)}-${p(dt.day)}T${p(h)}:${p(m)}`;
}

export function fromWall(dt: CalendarDateTime, timeZone: string): string {
  return zonedWallToUtc(wallToLocal(dt), timeZone).toISOString();
}

export function dayBounds(
  d: CalendarDate,
  timeZone: string,
  days = 1,
): { from: string; to: string } {
  const from = zonedWallToUtc(wallToLocal(d), timeZone);
  const to = zonedWallToUtc(wallToLocal(d.add({ days })), timeZone);
  return { from: from.toISOString(), to: to.toISOString() };
}

export const slotOf = (s: BoardSession): ScheduleSlot => ({
  id: s.eventId,
  title: `${s.teamName} ${s.title === s.teamName ? "" : `· ${s.title}`}`.trim(),
  teamId: s.teamId,
  start: s.start,
  end: s.end,
  resourceIds: s.resourceIds,
  coachStaffIds: s.coachStaffIds,
  status: s.status,
});

/**
 * A local conflict context from the board, for the instant preview while dragging.
 * Rosters are counts only (the console never receives other teams' athlete ids here),
 * so "athlete in two teams" and the ratio rule are left to the server check on drop.
 */
export function localContext(board: ScheduleBoard, now = new Date()): ConflictContext {
  const rosters: Record<string, Id<"athlete">[]> = {};
  for (const t of board.teams)
    rosters[t.id] = Array.from(
      { length: t.rosterSize },
      (_, i) => `ath_${t.id}_${i}` as Id<"athlete">,
    );
  return {
    slots: board.sessions.map(slotOf),
    resources: board.resources,
    rosters,
    staffNames: Object.fromEntries(
      board.coaches.map((c) => [c.staffId, `Coach ${c.name.split(" ")[0]}`]),
    ),
    timeZone: board.timeZone,
    season: board.season,
    breaks: board.season?.breaks ?? [],
    busy: board.busy,
    now,
  };
}

export function localPreview(
  board: ScheduleBoard,
  session: BoardSession,
  start: string,
  end: string,
  change: { resourceIds?: readonly Id<"resource">[]; coachStaffIds?: readonly Id<"staff">[] } = {},
): MovePreview {
  return previewMove(slotOf(session), start, end, localContext(board), change);
}

export { detectConflicts };

export const minutesBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 60_000);

/** "17:00" in the academy zone, in the UI locale. */
export const formatClock = (iso: string, timeZone: string): string =>
  formatInZone(iso, timeZone, { hour: "numeric", minute: "2-digit" });
export const formatClockRange = (a: string, b: string, tz: string) =>
  `${formatClock(a, tz)} – ${formatClock(b, tz)}`;

/**
 * The academy's zone as people read it: the city and the zone's short name ("Dubai (GMT+4)"),
 * never the IANA id alone.
 */
export function zoneLabel(timeZone: string, at: Date = new Date()): string {
  const city = (timeZone.split("/").pop() ?? timeZone).replaceAll("_", " ");
  const short = formatZoneName(timeZone, at);
  return short && short !== city ? `${city} (${short})` : city;
}

export const formatDay = (iso: string, timeZone: string): string =>
  formatInZone(iso, timeZone, { weekday: "short", day: "numeric", month: "short" });
