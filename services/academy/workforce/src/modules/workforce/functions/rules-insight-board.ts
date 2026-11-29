/*
 * workforce's insight board rules (W13, ACA-1358): pure, no I/O, no Encore, no clock (the caller passes `now`).
 * `api-insight-board.ts` reads shifts, assignments, clock events, swaps and the cover facts, then asks these functions for the
 * boards. Everything here is ids, counts and whole minutes: never a name, a place or a free-text note.
 *
 *   todayBoard(input): TodayBoard
 *       who is in by venue (a count and the ids), who is late (a live shift started more than the grace ago and nobody on it has
 *       clocked in), shifts nobody holds, whether a first aider and a safeguarding lead are on site (and which of the people in
 *       hold first aid: ids only, never a credential detail), and the day's minutes worked so far against the minutes planned.
 *       "In" is the person's LAST clock event of the day being an `in`. Without cover facts (safety not asked) the cover answers
 *       are null.
 *   periodBoard(input): PeriodBoard
 *       planned minutes against minutes actually clocked in and out, by venue; punctuality; cover and swaps asked and filled;
 *       empty shifts; credentials about to lapse for the people on the rota. Shares are whole per-mille, never floats.
 *   pairClock(events): { pairs; openIns; strayOuts }
 *       a person's events in time order: an `in` followed by an `out` is a pair; a pair longer than MAX_PAIR_MINUTES is not
 *       counted (the person forgot to clock out) and is reported as an open in.
 *
 * Named `-board` so it sits beside the range overview (`rules-insight.ts`, the tasks and hours read of ACA-937) without
 * sharing a file with it.
 */

export type InsightShiftStatus = "open" | "assigned" | "cancelled";

export interface InsightShift {
  id: string;
  venueId: string;
  startsAt: Date;
  endsAt: Date;
  status: InsightShiftStatus;
}

/** A live assignment (not released). */
export interface InsightAssignment {
  shiftId: string;
  staffId: string;
}

export interface InsightClock {
  staffId: string;
  shiftId: string | null;
  kind: "in" | "out";
  at: Date;
  flags: readonly string[];
}

export interface InsightSwap {
  state: string;
  createdAt: Date;
}

export type LapsingStatus = "expiring" | "expired";

export interface CoverFacts {
  firstAid: boolean;
  safeguardingLead: boolean;
  lapsing: readonly { kind: string; status: LapsingStatus; expiresOn: string }[];
}

export type CoverGap = "first_aider" | "safeguarding_lead";

/** A clocked pair longer than this is a forgotten clock-out, not hours worked. */
export const MAX_PAIR_MINUTES = 16 * 60;
/** Staff ids listed per answer; the counts are always the full counts. */
export const LIST_CAP = 100;

const MINUTE = 60_000;

const minutesBetween = (a: Date, b: Date): number =>
  Math.max(0, Math.round((b.getTime() - a.getTime()) / MINUTE));
const byTime = (a: InsightClock, b: InsightClock): number => a.at.getTime() - b.at.getTime();

/** A share of `part` in `whole` as whole per-mille (null when there is nothing to share). */
export function permille(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part * 1000) / whole) : null;
}

export interface ClockPair {
  staffId: string;
  shiftId: string | null;
  minutes: number;
  start: Date;
}

export function pairClock(events: readonly InsightClock[]): {
  pairs: ClockPair[];
  openIns: number;
  strayOuts: number;
  /** Each person's `in` still open at the end of the events (the latest one), by staff id. */
  open: Map<string, InsightClock>;
} {
  const pairs: ClockPair[] = [];
  let openIns = 0;
  let strayOuts = 0;
  const stillOpen = new Map<string, InsightClock>();
  const byStaff = new Map<string, InsightClock[]>();
  for (const e of events) {
    const list = byStaff.get(e.staffId);
    if (list) list.push(e);
    else byStaff.set(e.staffId, [e]);
  }
  for (const [staffId, list] of byStaff) {
    let open: InsightClock | null = null;
    for (const e of [...list].sort(byTime)) {
      if (e.kind === "in") {
        if (open) openIns += 1; // a second `in` with no `out`: the first was never closed
        open = e;
      } else if (!open) {
        strayOuts += 1;
      } else {
        const minutes = minutesBetween(open.at, e.at);
        if (minutes > MAX_PAIR_MINUTES) openIns += 1;
        else pairs.push({ staffId, shiftId: open.shiftId, minutes, start: open.at });
        open = null;
      }
    }
    if (open) {
      openIns += 1;
      stillOpen.set(staffId, open);
    }
  }
  return { pairs, openIns, strayOuts, open: stillOpen };
}

// --- today ------------------------------------------------------------------------------------------

export interface TodayVenue {
  venueId: string;
  /** People on a live or coming shift today. */
  expected: number;
  /** People whose last clock event today is an `in`, at this venue. */
  inCount: number;
  inStaffIds: string[];
  /** People on a live shift with no clock event after the grace. */
  lateCount: number;
  lateStaffIds: string[];
  /** People who clocked in with the `late` flag today. */
  arrivedLate: number;
  liveShifts: number;
  /** Shifts not cancelled, not over, that nobody holds. */
  emptyShiftIds: string[];
  /** null = not asked (safety did not answer); else whether anyone in here has it. */
  firstAiderOnSite: boolean | null;
  /** The people in here who hold a valid first-aid credential (ids only; empty when not asked). */
  firstAiderStaffIds: string[];
  safeguardingLeadOnSite: boolean | null;
  /** Closed words: a live shift here with nobody in who holds the cover. */
  coverGaps: CoverGap[];
  /** The day's held shift minutes here (each person on a shift counts its length). */
  plannedMinutes: number;
  /** Minutes clocked here so far today: closed pairs, plus an open `in` up to now. */
  workedMinutes: number;
}

export interface TodayBoard {
  venues: TodayVenue[];
  totals: {
    expected: number;
    inCount: number;
    lateCount: number;
    emptyShifts: number;
    liveShifts: number;
    plannedMinutes: number;
    workedMinutes: number;
    /** Worked so far against the day's plan, whole per-mille (null when nothing is planned). */
    workedShare: number | null;
    /** Venues with a live shift and a cover gap, by gap (null when safety was not asked). */
    venuesWithoutFirstAider: number | null;
    venuesWithoutSafeguardingLead: number | null;
  };
}

export function todayBoard(input: {
  now: Date;
  /** Shifts that touch the day. */
  shifts: readonly InsightShift[];
  assignments: readonly InsightAssignment[];
  /** Clock events of the day, any order. */
  clocks: readonly InsightClock[];
  graceMinutes: number;
  /** Cover facts by staff id; null when safety was not asked. */
  cover: ReadonlyMap<string, CoverFacts> | null;
}): TodayBoard {
  const { now, graceMinutes } = input;
  const nowMs = now.getTime();
  const shifts = input.shifts.filter((s) => s.status !== "cancelled");
  const heldBy = new Map<string, string[]>();
  for (const a of input.assignments) {
    const list = heldBy.get(a.shiftId) ?? [];
    if (!list.includes(a.staffId)) list.push(a.staffId);
    heldBy.set(a.shiftId, list);
  }
  const shiftOf = new Map(shifts.map((s) => [s.id, s]));
  // Only events up to `now` count: a board for a past moment never reads what came after it.
  const clocks = input.clocks.filter((e) => e.at.getTime() <= nowMs);

  // Each person's last event of the day decides whether they are in, and where.
  const last = new Map<string, InsightClock>();
  for (const e of [...clocks].sort(byTime)) last.set(e.staffId, e);
  const liveShiftOf = (staffId: string): InsightShift | undefined =>
    shifts.find(
      (s) =>
        (heldBy.get(s.id) ?? []).includes(staffId) &&
        s.startsAt.getTime() <= nowMs &&
        nowMs < s.endsAt.getTime(),
    );
  const placeOf = (e: InsightClock): InsightShift | undefined =>
    (e.shiftId ? shiftOf.get(e.shiftId) : undefined) ?? liveShiftOf(e.staffId);

  const venues = new Map<string, TodayVenue>();
  const venue = (venueId: string): TodayVenue => {
    let v = venues.get(venueId);
    if (!v) {
      v = {
        venueId,
        expected: 0,
        inCount: 0,
        inStaffIds: [],
        lateCount: 0,
        lateStaffIds: [],
        arrivedLate: 0,
        liveShifts: 0,
        emptyShiftIds: [],
        firstAiderOnSite: input.cover ? false : null,
        firstAiderStaffIds: [],
        safeguardingLeadOnSite: input.cover ? false : null,
        coverGaps: [],
        plannedMinutes: 0,
        workedMinutes: 0,
      };
      venues.set(venueId, v);
    }
    return v;
  };

  const expectedSeen = new Set<string>();
  for (const s of shifts) {
    const v = venue(s.venueId);
    const over = s.endsAt.getTime() <= nowMs;
    const live = s.startsAt.getTime() <= nowMs && !over;
    const held = heldBy.get(s.id) ?? [];
    v.plannedMinutes += minutesBetween(s.startsAt, s.endsAt) * held.length;
    if (live) v.liveShifts += 1;
    if (!over && held.length === 0) v.emptyShiftIds.push(s.id);
    if (!over)
      for (const staffId of held) {
        const k = `${s.venueId}:${staffId}`;
        if (!expectedSeen.has(k)) {
          expectedSeen.add(k);
          v.expected += 1;
        }
      }
    if (live && nowMs >= s.startsAt.getTime() + graceMinutes * MINUTE)
      for (const staffId of held) {
        const clockedIn = clocks.some(
          (e) =>
            e.staffId === staffId && e.kind === "in" && (e.shiftId === s.id || e.shiftId === null),
        );
        if (!clockedIn && !v.lateStaffIds.includes(staffId)) {
          v.lateCount += 1;
          v.lateStaffIds.push(staffId);
        }
      }
  }

  for (const [staffId, e] of last) {
    if (e.kind !== "in") continue;
    // Where they are: the shift on their event, else the shift they hold right now, else nowhere the board can place.
    const placed = placeOf(e);
    if (!placed) continue;
    const v = venue(placed.venueId);
    v.inCount += 1;
    v.inStaffIds.push(staffId);
    const c = input.cover?.get(staffId);
    if (c?.firstAid) {
      v.firstAiderOnSite = true;
      v.firstAiderStaffIds.push(staffId);
    }
    if (c?.safeguardingLead) v.safeguardingLeadOnSite = true;
  }
  for (const e of clocks)
    if (e.kind === "in" && e.flags.includes("late")) {
      const s = e.shiftId ? shiftOf.get(e.shiftId) : undefined;
      if (s) venue(s.venueId).arrivedLate += 1;
    }

  // Minutes worked so far: closed pairs, plus an `in` still open up to now (a forgotten clock-out over the cap is not hours).
  const { pairs, open } = pairClock(clocks);
  const venueOfShift = (shiftId: string | null): string | null =>
    shiftId ? (shiftOf.get(shiftId)?.venueId ?? null) : null;
  for (const p of pairs) {
    const id = venueOfShift(p.shiftId);
    if (id) venue(id).workedMinutes += p.minutes;
  }
  for (const e of open.values()) {
    const minutes = minutesBetween(e.at, now);
    const placed = placeOf(e);
    if (placed && minutes <= MAX_PAIR_MINUTES) venue(placed.venueId).workedMinutes += minutes;
  }

  const out = [...venues.values()].sort((a, b) => a.venueId.localeCompare(b.venueId));
  for (const v of out) {
    v.inStaffIds = v.inStaffIds.sort().slice(0, LIST_CAP);
    v.lateStaffIds = v.lateStaffIds.sort().slice(0, LIST_CAP);
    v.emptyShiftIds = v.emptyShiftIds.sort().slice(0, LIST_CAP);
    v.firstAiderStaffIds = v.firstAiderStaffIds.sort().slice(0, LIST_CAP);
    if (v.liveShifts > 0 && input.cover) {
      if (v.firstAiderOnSite === false) v.coverGaps.push("first_aider");
      if (v.safeguardingLeadOnSite === false) v.coverGaps.push("safeguarding_lead");
    }
  }
  const sum = (f: (v: TodayVenue) => number) => out.reduce((n, v) => n + f(v), 0);
  const gaps = (gap: CoverGap) =>
    input.cover ? out.filter((v) => v.coverGaps.includes(gap)).length : null;
  const planned = sum((v) => v.plannedMinutes);
  const worked = sum((v) => v.workedMinutes);
  return {
    venues: out,
    totals: {
      expected: sum((v) => v.expected),
      inCount: sum((v) => v.inCount),
      lateCount: sum((v) => v.lateCount),
      emptyShifts: sum((v) => v.emptyShiftIds.length),
      liveShifts: sum((v) => v.liveShifts),
      plannedMinutes: planned,
      workedMinutes: worked,
      workedShare: permille(worked, planned),
      venuesWithoutFirstAider: gaps("first_aider"),
      venuesWithoutSafeguardingLead: gaps("safeguarding_lead"),
    },
  };
}

// --- the period -------------------------------------------------------------------------------------

export interface PeriodVenue {
  /** null: hours clocked with no shift attached. */
  venueId: string | null;
  plannedMinutes: number;
  workedMinutes: number;
}

export interface PeriodLapsing {
  staffId: string;
  kind: string;
  status: LapsingStatus;
  expiresOn: string;
}

export interface PeriodBoard {
  plannedMinutes: number;
  workedMinutes: number;
  /** Worked against planned, whole per-mille (null when nothing was planned). */
  workedShare: number | null;
  byVenue: PeriodVenue[];
  arrivals: number;
  lateArrivals: number;
  earlyArrivals: number;
  /** Arrivals that were not late, whole per-mille (null with no arrivals). */
  onTimeShare: number | null;
  flaggedEvents: number;
  manualEvents: number;
  openIns: number;
  strayOuts: number;
  emptyShifts: number;
  swapsAsked: number;
  swapsFilled: number;
  /** Cover and swaps asked that were approved, whole per-mille. */
  filledShare: number | null;
  lapsing: PeriodLapsing[];
}

export function periodBoard(input: {
  shifts: readonly InsightShift[];
  assignments: readonly InsightAssignment[];
  clocks: readonly InsightClock[];
  swaps: readonly InsightSwap[];
  cover: ReadonlyMap<string, CoverFacts> | null;
}): PeriodBoard {
  const shifts = input.shifts.filter((s) => s.status !== "cancelled");
  const shiftOf = new Map(shifts.map((s) => [s.id, s]));
  const held = new Map<string, Set<string>>();
  for (const a of input.assignments)
    held.set(a.shiftId, (held.get(a.shiftId) ?? new Set()).add(a.staffId));

  const venues = new Map<string | null, PeriodVenue>();
  const venue = (id: string | null): PeriodVenue => {
    let v = venues.get(id);
    if (!v) {
      v = { venueId: id, plannedMinutes: 0, workedMinutes: 0 };
      venues.set(id, v);
    }
    return v;
  };
  let planned = 0;
  let empty = 0;
  for (const s of shifts) {
    const people = held.get(s.id)?.size ?? 0;
    const minutes = minutesBetween(s.startsAt, s.endsAt) * people;
    planned += minutes;
    venue(s.venueId).plannedMinutes += minutes;
    if (people === 0) empty += 1;
  }

  const { pairs, openIns, strayOuts } = pairClock(input.clocks);
  let worked = 0;
  for (const p of pairs) {
    worked += p.minutes;
    venue(p.shiftId ? (shiftOf.get(p.shiftId)?.venueId ?? null) : null).workedMinutes += p.minutes;
  }

  const arrivals = input.clocks.filter((e) => e.kind === "in" && e.shiftId !== null);
  const late = arrivals.filter((e) => e.flags.includes("late")).length;
  const early = arrivals.filter((e) => e.flags.includes("early")).length;

  const filled = input.swaps.filter((s) => s.state === "approved").length;
  const lapsing: PeriodLapsing[] = [];
  if (input.cover) {
    const people = new Set<string>();
    for (const set of held.values()) for (const id of set) people.add(id);
    for (const staffId of [...people].sort())
      for (const l of input.cover.get(staffId)?.lapsing ?? []) lapsing.push({ staffId, ...l });
  }

  return {
    plannedMinutes: planned,
    workedMinutes: worked,
    workedShare: permille(worked, planned),
    byVenue: [...venues.values()].sort((a, b) => (a.venueId ?? "").localeCompare(b.venueId ?? "")),
    arrivals: arrivals.length,
    lateArrivals: late,
    earlyArrivals: early,
    onTimeShare: permille(arrivals.length - late, arrivals.length),
    flaggedEvents: input.clocks.filter((e) => e.flags.length > 0).length,
    manualEvents: input.clocks.filter((e) => e.flags.includes("manual")).length,
    openIns,
    strayOuts,
    emptyShifts: empty,
    swapsAsked: input.swaps.length,
    swapsFilled: filled,
    filledShare: permille(filled, input.swaps.length),
    lapsing: lapsing.slice(0, LIST_CAP * 2),
  };
}
