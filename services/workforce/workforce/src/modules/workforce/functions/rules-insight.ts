import type {
  WorkforceTaskState,
  WorkforceTimesheetFlag,
  WorkforceTimesheetWire,
} from "../../../../../../platform/service-kit/contracts/workforce";

/*
 * Hours to pay and the workforce insight (ACA-937, R1-113): pure, no I/O. Both are read from the
 * timesheets (`rules-timesheet.ts`, paired from the clock on every read) and the rota, tasks and
 * requests of a range; nothing is stored. HOURS ONLY: no rate, amount or currency is ever read or
 * returned here. Pay stays in services/money/finance (it reads hours through the internal
 * `timesheets` contract call).
 *
 * Exported signatures (keep this block current):
 *
 *   OPEN_FLAGS                               entry flags that keep a person's hours from being ready
 *   interface HoursLine { staffId; workedMinutes; scheduledMinutes; overtimeMinutes;
 *                         outsideShiftMinutes; daysWorked; openEntries; exceptions; ready }
 *   hoursToPay(sheets): { people: HoursLine[]; totals: HoursTotals }
 *   interface InsightInput { today; shifts; tasks; checklists; sheets; pendingLeave; pendingSwaps }
 *   insightOf(input): InsightNumbers
 */

/** An entry with one of these is not settled: the hours can't be handed to payroll as they stand. */
export const OPEN_FLAGS: ReadonlySet<WorkforceTimesheetFlag> = new Set([
  "missing_in",
  "missing_out",
  "in_progress",
]);

export interface HoursLine {
  staffId: string;
  /** Paired minutes in the range. */
  workedMinutes: number;
  /** The planned length of the distinct shifts worked or assigned. */
  scheduledMinutes: number;
  /** Minutes worked past each shift's length (entries on a shift only). */
  overtimeMinutes: number;
  /** Minutes worked outside any shift. */
  outsideShiftMinutes: number;
  /** Local dates with any worked minutes. */
  daysWorked: number;
  /** Entries still missing a side or in progress. */
  openEntries: number;
  /** Entries a person should look at (the timesheet's own count). */
  exceptions: number;
  /** No open entry: the hours can go to payroll as they stand. */
  ready: boolean;
}

export interface HoursTotals {
  people: number;
  workedMinutes: number;
  scheduledMinutes: number;
  overtimeMinutes: number;
  outsideShiftMinutes: number;
  openEntries: number;
  exceptions: number;
  /** People whose hours are ready. */
  ready: number;
}

/** One line per person with any entry, the longest worked first (then by id), and the totals. */
export function hoursToPay(sheets: readonly WorkforceTimesheetWire[]): {
  people: HoursLine[];
  totals: HoursTotals;
} {
  const people: HoursLine[] = [];
  for (const s of sheets) {
    if (s.entries.length === 0) continue;
    let overtime = 0;
    let outside = 0;
    let open = 0;
    const days = new Set<string>();
    for (const e of s.entries) {
      if (e.workedMinutes > 0) days.add(e.date);
      if (e.shiftId === null) outside += e.workedMinutes;
      else if (e.scheduledMinutes !== null)
        overtime += Math.max(0, e.workedMinutes - e.scheduledMinutes);
      if (e.flags.some((f) => OPEN_FLAGS.has(f))) open += 1;
    }
    people.push({
      staffId: s.staffId,
      workedMinutes: s.workedMinutes,
      scheduledMinutes: s.scheduledMinutes,
      overtimeMinutes: overtime,
      outsideShiftMinutes: outside,
      daysWorked: days.size,
      openEntries: open,
      exceptions: s.exceptions,
      ready: open === 0,
    });
  }
  people.sort((a, b) => b.workedMinutes - a.workedMinutes || a.staffId.localeCompare(b.staffId));
  const sum = (k: keyof Omit<HoursLine, "staffId" | "ready" | "daysWorked">) =>
    people.reduce((n, p) => n + p[k], 0);
  return {
    people,
    totals: {
      people: people.length,
      workedMinutes: sum("workedMinutes"),
      scheduledMinutes: sum("scheduledMinutes"),
      overtimeMinutes: sum("overtimeMinutes"),
      outsideShiftMinutes: sum("outsideShiftMinutes"),
      openEntries: sum("openEntries"),
      exceptions: sum("exceptions"),
      ready: people.filter((p) => p.ready).length,
    },
  };
}

export interface InsightShift {
  /** open | assigned | cancelled */
  status: string;
  startsAt: Date;
  endsAt: Date;
}

export interface InsightTask {
  state: WorkforceTaskState;
  /** YYYY-MM-DD */
  dueOn: string;
}

export interface InsightInput {
  /** Today's local date (YYYY-MM-DD) in the academy's zone: an open task due before it is overdue. */
  today: string;
  shifts: readonly InsightShift[];
  tasks: readonly InsightTask[];
  /** Live checklists (one per shift and template) with their progress. */
  checklists: readonly { complete: boolean }[];
  sheets: readonly WorkforceTimesheetWire[];
  /** Leave requests waiting for a manager. */
  pendingLeave: number;
  /** Swaps and cover offers waiting for someone (asked or accepted). */
  pendingSwaps: number;
}

export interface InsightNumbers {
  shifts: {
    total: number;
    /** Not cancelled, nobody on it. */
    open: number;
    assigned: number;
    cancelled: number;
    /** Planned minutes of the shifts that are not cancelled. */
    plannedMinutes: number;
    /** Assigned share of the live shifts, 0..100 (whole percent); null with none. */
    filledPercent: number | null;
  };
  tasks: {
    total: number;
    open: number;
    done: number;
    cancelled: number;
    /** Open and due before today. */
    overdue: number;
    /** Done share of the live tasks, 0..100; null with none. */
    donePercent: number | null;
  };
  checklists: { total: number; complete: number };
  hours: {
    workedMinutes: number;
    overtimeMinutes: number;
    openEntries: number;
    exceptions: number;
    /** Entries flagged late. */
    late: number;
    /** Assigned shifts that ended with no clock at all. */
    noClock: number;
  };
  requests: { pendingLeave: number; pendingSwaps: number };
}

const percent = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part / whole) * 100);

/** The insight numbers for one range. Counts and minutes only; never a name, a note or an amount. */
export function insightOf(input: InsightInput): InsightNumbers {
  let open = 0;
  let assigned = 0;
  let cancelled = 0;
  let planned = 0;
  for (const s of input.shifts) {
    if (s.status === "cancelled") {
      cancelled += 1;
      continue;
    }
    if (s.status === "assigned") assigned += 1;
    else open += 1;
    planned += Math.max(0, Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 60_000));
  }
  let tOpen = 0;
  let tDone = 0;
  let tCancelled = 0;
  let overdue = 0;
  for (const t of input.tasks) {
    if (t.state === "cancelled") tCancelled += 1;
    else if (t.state === "done") tDone += 1;
    else {
      tOpen += 1;
      if (t.dueOn < input.today) overdue += 1;
    }
  }
  const hours = hoursToPay(input.sheets);
  let late = 0;
  let noClock = 0;
  for (const s of input.sheets)
    for (const e of s.entries) {
      if (e.flags.includes("late")) late += 1;
      if (e.flags.includes("no_clock")) noClock += 1;
    }
  return {
    shifts: {
      total: input.shifts.length,
      open,
      assigned,
      cancelled,
      plannedMinutes: planned,
      filledPercent: percent(assigned, open + assigned),
    },
    tasks: {
      total: input.tasks.length,
      open: tOpen,
      done: tDone,
      cancelled: tCancelled,
      overdue,
      donePercent: percent(tDone, tOpen + tDone),
    },
    checklists: {
      total: input.checklists.length,
      complete: input.checklists.filter((c) => c.complete).length,
    },
    hours: {
      workedMinutes: hours.totals.workedMinutes,
      overtimeMinutes: hours.totals.overtimeMinutes,
      openEntries: hours.totals.openEntries,
      exceptions: hours.totals.exceptions,
      late,
      noClock,
    },
    requests: { pendingLeave: input.pendingLeave, pendingSwaps: input.pendingSwaps },
  };
}
