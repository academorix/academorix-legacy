import { KINDS } from "../model/kinds";
import type { PlanOption, PlannedSpace } from "./types";

/*
 * Planner row P7: the draft timetable. Pure arithmetic on "HH:MM" strings (no Date, no time zone): for every space that holds
 * sessions, the whole sessions that fit in each weekday's bookable window, and the weekly total. A window that is not a whole
 * number of sessions leaves the remainder unused; the remainder is a field (`unusedMinutes`), not prose.
 */

/** 0 = Sunday, 1 = Monday, ... 6 = Saturday (the JavaScript convention; the caller maps its own week start). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** One bookable window of a weekday. A weekday may have several windows; overlapping ones count once. */
export interface BookableHours {
  weekday: Weekday;
  /** "HH:MM", 24 hour clock. */
  from: string;
  /** "HH:MM"; "24:00" is allowed for midnight. A window that ends at or before `from` is empty. */
  to: string;
}

export interface TimetableSlot {
  start: string;
  end: string;
}

export interface DayTimetable {
  weekday: Weekday;
  /** Minutes of bookable hours that day (overlaps counted once). */
  windowMinutes: number;
  slots: TimetableSlot[];
  /** Minutes of the window that do not make a whole session. */
  unusedMinutes: number;
}

export interface SpaceTimetable {
  /** The space's name, or "<name>, half A" for a part of a split space. */
  name: string;
  kind: string;
  /** The split space this is a part of, or null. */
  partOf: string | null;
  /** All seven weekdays, 0 to 6, in order. */
  days: DayTimetable[];
  slotsPerWeek: number;
  unusedMinutesPerWeek: number;
  /** slotsPerWeek x fillPercent, rounded half up; null when no fill was given. */
  bookedPerWeek: number | null;
}

export interface Timetable {
  optionKey: string;
  sessionMinutes: number;
  fillPercent: number | null;
  spaces: SpaceTimetable[];
  totalSlotsPerWeek: number;
  totalBookedPerWeek: number | null;
}

/*
 * Kinds that are not places where a session runs: rooms and zones around the sessions. A kind outside the library (a flat
 * slab) is not a session space either. The planner's "Clubhouse" is a reception room (see below).
 */
const NOT_SESSION_KINDS = new Set([
  "reception",
  "changing",
  "gallery",
  "store",
  "stand",
  "canopy",
  "pickup",
  "car-park",
  "part",
]);

const CLUBHOUSE_NAME = /clubhouse/i;

/**
 * True for the clubhouse: a reception room, or an indoor or unknown-kind space named Clubhouse. An outdoor pitch or court that
 * happens to have the word in its name ("Clubhouse Pitch") is still a place for sessions. Shared with the opening kit.
 */
export const isClubhouse = (s: Pick<PlannedSpace, "kind" | "name">): boolean =>
  s.kind === "reception" || (CLUBHOUSE_NAME.test(s.name) && KINDS[s.kind]?.group !== "outdoor");

/** True for a space where sessions run (a pitch, court, hall, pool, studio). */
export const isSessionSpace = (s: Pick<PlannedSpace, "kind" | "name">): boolean => {
  const info = KINDS[s.kind];
  if (!info) return false;
  if (info.group !== "outdoor" && info.group !== "indoor") return false;
  return !NOT_SESSION_KINDS.has(s.kind) && !isClubhouse(s);
};

const TIME = /^(\d{1,2}):(\d{2})$/;

/** Minutes since midnight for "HH:MM" (0:00 to 24:00). Throws on anything else. */
export function toMinutes(time: string): number {
  const m = TIME.exec(time);
  if (!m) throw new RangeError(`"${time}" is not a time like 15:00`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min !== 0)) {
    throw new RangeError(`"${time}" is not a time between 00:00 and 24:00`);
  }
  return h * 60 + min;
}

export function toClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** The weekday's windows as sorted, non-overlapping [from, to] minute pairs; empty windows dropped. */
function windowsOf(hours: BookableHours[], weekday: Weekday): [number, number][] {
  const spans = hours
    .filter((h) => h.weekday === weekday)
    .map((h): [number, number] => [toMinutes(h.from), toMinutes(h.to)])
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

function dayOf(hours: BookableHours[], weekday: Weekday, sessionMinutes: number): DayTimetable {
  const slots: TimetableSlot[] = [];
  let windowMinutes = 0;
  for (const [from, to] of windowsOf(hours, weekday)) {
    windowMinutes += to - from;
    for (let at = from; at + sessionMinutes <= to; at += sessionMinutes) {
      slots.push({ start: toClock(at), end: toClock(at + sessionMinutes) });
    }
  }
  return {
    weekday,
    windowMinutes,
    slots,
    unusedMinutes: windowMinutes - slots.length * sessionMinutes,
  };
}

/** A split space contributes its parts ("Pitch 1, half A"); anything else contributes itself. */
function sessionUnits(space: PlannedSpace): { name: string; partOf: string | null }[] {
  const parts = Math.floor(space.parts ?? 1);
  if (parts < 2) return [{ name: space.name, partOf: null }];
  const word = parts === 2 ? "half" : "part";
  return Array.from({ length: parts }, (_, i) => ({
    name: `${space.name}, ${word} ${String.fromCharCode(65 + i)}`,
    partOf: space.name,
  }));
}

/** Half up, in integers (no float drift on x.5). */
const percentOf = (n: number, percent: number): number => Math.floor((n * percent * 2 + 100) / 200);

/**
 * The draft timetable of an option: for each session space (parts of a split space instead of the space), the slots of whole
 * sessions per weekday and the slots per week. `fillPercent` (0 to 100) is the share of slots booked, for the booked figures.
 */
export function draftTimetable(
  option: PlanOption,
  hours: BookableHours[],
  sessionMinutes: number,
  fillPercent?: number,
): Timetable {
  if (!Number.isInteger(sessionMinutes) || sessionMinutes <= 0) {
    throw new RangeError(`A session is a whole number of minutes above 0, not ${sessionMinutes}`);
  }
  const fill =
    fillPercent === undefined ? null : Math.min(100, Math.max(0, Math.round(fillPercent)));
  for (const h of hours) {
    if (!Number.isInteger(h.weekday) || h.weekday < 0 || h.weekday > 6) {
      throw new RangeError(
        `A weekday is a whole number from 0 (Sunday) to 6 (Saturday), not ${h.weekday}`,
      );
    }
  }
  const weekdays: Weekday[] = [0, 1, 2, 3, 4, 5, 6];
  const days = weekdays.map((d) => dayOf(hours, d, sessionMinutes));
  const slotsPerWeek = days.reduce((n, d) => n + d.slots.length, 0);
  const unusedMinutesPerWeek = days.reduce((n, d) => n + d.unusedMinutes, 0);

  const spaces: SpaceTimetable[] = [];
  for (const space of option.spaces) {
    if (!isSessionSpace(space)) continue;
    for (const unit of sessionUnits(space)) {
      spaces.push({
        name: unit.name,
        kind: space.kind,
        partOf: unit.partOf,
        days: days.map((d) => ({ ...d, slots: d.slots.map((s) => ({ ...s })) })),
        slotsPerWeek,
        unusedMinutesPerWeek,
        bookedPerWeek: fill === null ? null : percentOf(slotsPerWeek, fill),
      });
    }
  }
  const totalSlotsPerWeek = spaces.reduce((n, s) => n + s.slotsPerWeek, 0);
  return {
    optionKey: option.key,
    sessionMinutes,
    fillPercent: fill,
    spaces,
    totalSlotsPerWeek,
    totalBookedPerWeek:
      fill === null ? null : spaces.reduce((n, s) => n + (s.bookedPerWeek ?? 0), 0),
  };
}
