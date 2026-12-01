import type { FindingSeverity, InspectionKind, InspectionStatus } from "../../contracts/common";
import type { VisitKind } from "../../contracts/visit-kinds";
import {
  BASE_ACADEMIES,
  CHECKLIST,
  LOCAL_TODAY,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import { reportSent, type StoredFieldVisit } from "./field-data";
import { figuresOf } from "./figures";

/*
 * Every visit of the sample world, shared by the overview, the map, the drawers and the
 * inspections domain, so they can never disagree. The month of the sample day holds the board's
 * 23 visits (14 done, 4 today, 5 unannounced); the earlier ones are each named academy's history.
 * A visit planned in the demo is kept in `FixtureState.plannedInspections` and joins the list.
 *
 * Nothing here names a place: a visit is at a branch slot of an academy, and the authority's
 * definition says what that branch is called and where it is.
 */

export type Findings = Partial<Record<FindingSeverity, number>>;

export interface InspectionRecord {
  id: string;
  /** Year and serial of its number; the authority adds its own prefix. */
  serial: string;
  academy: AcademyKey;
  /** Index into the academy's branches. */
  branch: number;
  kind: InspectionKind;
  date: string;
  time: string;
  inspector: OfficialKey;
  status: InspectionStatus;
  findings?: Findings;
  /** The kind in the nine of `VISIT_KINDS`, for a visit planned with one; the others read it from `kind`. */
  visitKind?: VisitKind;
  /** False for an unannounced visit: the academy learns of it when the inspector arrives. */
  noticeToAcademy: boolean;
  plannedBy?: OfficialKey;
  /** Local time of the sample world. */
  plannedAt?: string;
}

/** A visit planned in the demo, as it is kept in storage. */
export interface StoredInspection {
  id: string;
  serial: string;
  academy: AcademyKey;
  branch: number;
  kind: InspectionKind;
  date: string;
  time: string;
  inspector: OfficialKey;
  visitKind?: VisitKind;
  noticeToAcademy: boolean;
  plannedBy: OfficialKey;
  plannedAt: string;
}

type Seed = [
  id: string,
  serial: string,
  date: string,
  time: string,
  academy: AcademyKey,
  branch: number,
  kind: InspectionKind,
  inspector: OfficialKey,
  status: InspectionStatus,
  findings?: Findings,
];

const B = "inspector_b" as const;
const C = "inspector_c" as const;

const SEEDS: readonly Seed[] = [
  // Each named academy's history.
  [
    "ins_2025_0044",
    "2025-0044",
    "2025-02-11",
    "10:00",
    "elite",
    0,
    "planned",
    B,
    "done",
    { minor: 1 },
  ],
  ["ins_2025_0131", "2025-0131", "2025-06-04", "10:00", "elite", 0, "renewal", B, "done", {}],
  ["ins_2025_0297", "2025-0297", "2025-11-19", "09:30", "elite", 1, "thematic", B, "done", {}],
  ["ins_2026_0038", "2026-0038", "2026-02-12", "09:30", "elite", 1, "planned", B, "done", {}],
  [
    "ins_2026_0071",
    "2026-0071",
    "2026-03-12",
    "10:00",
    "volleyball",
    0,
    "planned",
    C,
    "done",
    { major: 2 },
  ],
  [
    "ins_2026_0079",
    "2026-0079",
    "2026-03-18",
    "10:00",
    "dunes",
    0,
    "renewal",
    C,
    "done",
    { minor: 1 },
  ],
  [
    "ins_2026_0096",
    "2026-0096",
    "2026-04-02",
    "10:00",
    "football_portal",
    0,
    "planned",
    B,
    "done",
    { minor: 3 },
  ],
  [
    "ins_2026_0142",
    "2026-0142",
    "2026-06-03",
    "10:00",
    "elite",
    0,
    "planned",
    B,
    "done",
    { minor: 1 },
  ],
  [
    "ins_2026_0236",
    "2026-0236",
    "2026-08-14",
    "16:00",
    "falcons",
    0,
    "planned",
    C,
    "done",
    { major: 3 },
  ],
  [
    "ins_2026_0302",
    "2026-0302",
    "2026-10-14",
    "15:00",
    "ace_tennis",
    0,
    "planned",
    B,
    "done",
    { major: 1, minor: 1 },
  ],
  [
    "ins_2026_0311",
    "2026-0311",
    "2026-10-21",
    "10:20",
    "karate",
    0,
    "planned",
    B,
    "done",
    { critical: 1 },
  ],
  // The month of the sample day: 12 done before today, 4 today, 7 to come.
  [
    "ins_2026_0318",
    "2026-0318",
    "2026-11-02",
    "10:00",
    "football_portal",
    0,
    "unannounced",
    B,
    "done",
    { minor: 1 },
  ],
  ["ins_2026_0319", "2026-0319", "2026-11-03", "10:00", "trail", 0, "unannounced", B, "done", {}],
  ["ins_2026_0320", "2026-0320", "2026-11-04", "09:30", "gymnastics", 0, "thematic", B, "done", {}],
  [
    "ins_2026_0321",
    "2026-0321",
    "2026-11-04",
    "14:00",
    "football_portal",
    1,
    "thematic",
    B,
    "done",
    {},
  ],
  [
    "ins_2026_0322",
    "2026-0322",
    "2026-11-05",
    "16:00",
    "ace_tennis",
    0,
    "unannounced",
    C,
    "done",
    {},
  ],
  ["ins_2026_0323", "2026-0323", "2026-11-09", "10:00", "padel", 0, "planned", C, "done", {}],
  ["ins_2026_0324", "2026-0324", "2026-11-09", "11:00", "ace_tennis", 0, "thematic", B, "done", {}],
  [
    "ins_2026_0325",
    "2026-0325",
    "2026-11-10",
    "10:00",
    "dunes",
    0,
    "planned",
    C,
    "done",
    { minor: 1 },
  ],
  ["ins_2026_0326", "2026-0326", "2026-11-10", "11:00", "trail", 0, "thematic", B, "done", {}],
  [
    "ins_2026_0327",
    "2026-0327",
    "2026-11-11",
    "16:30",
    "gymnastics",
    0,
    "unannounced",
    C,
    "done",
    {},
  ],
  ["ins_2026_0328", "2026-0328", "2026-11-12", "15:00", "padel", 0, "follow_up", C, "done", {}],
  ["ins_2026_0329", "2026-0329", "2026-11-13", "10:00", "trail", 0, "follow_up", B, "done", {}],
  [
    "ins_today_1",
    "2026-0330",
    LOCAL_TODAY,
    "09:30",
    "gymnastics",
    0,
    "planned",
    B,
    "done",
    { minor: 2 },
  ],
  ["ins_today_2", "2026-0331", LOCAL_TODAY, "11:00", "trail", 0, "renewal", B, "done", {}],
  ["ins_today_3", "2026-0332", LOCAL_TODAY, "15:30", "ace_tennis", 0, "follow_up", B, "on_site"],
  ["ins_today_4", "2026-0333", LOCAL_TODAY, "17:30", "falcons", 0, "unannounced", C, "next"],
  ["ins_planned_elite", "2026-0334", "2026-11-18", "10:00", "elite", 0, "planned", B, "planned"],
  [
    "ins_2026_0335",
    "2026-0335",
    "2026-11-19",
    "10:00",
    "football_portal",
    1,
    "follow_up",
    B,
    "planned",
  ],
  ["ins_2026_0336", "2026-0336", "2026-11-23", "11:00", "gymnastics", 0, "follow_up", B, "planned"],
  ["ins_2026_0337", "2026-0337", "2026-11-24", "10:00", "handball", 0, "planned", C, "planned"],
  ["ins_2026_0338", "2026-0338", "2026-11-25", "10:00", "swim_new", 0, "planned", B, "planned"],
  [
    "ins_2026_0339",
    "2026-0339",
    "2026-11-25",
    "10:30",
    "football_portal",
    0,
    "planned",
    B,
    "planned",
  ],
  ["ins_2026_0340", "2026-0340", "2026-11-27", "10:00", "dunes", 0, "follow_up", C, "planned"],
];

/** The serial the first visit planned in the demo takes. */
const NEXT_SERIAL = 341;

export const INSPECTION_SEEDS: readonly InspectionRecord[] = SEEDS.map(
  ([id, serial, date, time, academy, branch, kind, inspector, status, findings]) => ({
    id,
    serial,
    academy,
    branch,
    kind,
    date,
    time,
    inspector,
    status,
    findings,
    noticeToAcademy: kind !== "unannounced",
  }),
);

/** Days an inspector is away, and days a branch told the authority it is closed. */
export const INSPECTOR_LEAVE: readonly { inspector: OfficialKey; from: string; to: string }[] = [
  { inspector: "inspector_c", from: "2026-11-23", to: "2026-11-26" },
];
export const BRANCH_CLOSURES: readonly {
  academy: AcademyKey;
  branch: number;
  date: string;
  reason: "works";
}[] = [{ academy: "elite", branch: 2, date: "2026-11-26", reason: "works" }];

/** How long a visit takes, for telling whether an inspector is free. */
export const VISIT_MINUTES = 120;

const byWhen = (a: InspectionRecord, b: InspectionRecord) =>
  a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.serial.localeCompare(b.serial);

/** Every visit: the sample world's, then the ones planned in the demo, oldest first. */
export function allInspections(state: {
  plannedInspections: readonly StoredInspection[];
  /** On an authority's first day there is no visit yet but the ones planned since. */
  shows?: { firstRun: boolean };
  /** Visits carried out in the demo (./field-data.ts): started, and closed with a report. */
  fieldVisits?: Record<string, StoredFieldVisit>;
  /** Visits moved to another day or time (the inspection spine's `rescheduleVisit`). */
  spine?: { rescheduled?: Record<string, { date: string; time: string }> };
}): InspectionRecord[] {
  return [
    ...(state.shows?.firstRun ? [] : INSPECTION_SEEDS),
    ...state.plannedInspections.map((p) => ({ ...p, status: "planned" as const })),
  ]
    .map((i) => carriedOut(i, state.fieldVisits?.[i.id]))
    .map((i) => ({ ...i, ...state.spine?.rescheduled?.[i.id] }))
    .sort(byWhen);
}

/** A visit started in the demo is on site; once its report has left the device it is done. */
function carriedOut(i: InspectionRecord, visit: StoredFieldVisit | undefined): InspectionRecord {
  if (!visit || i.status === "done" || i.status === "cancelled") return i;
  if (reportSent(visit)) {
    const findings: Findings = {};
    for (const f of visit.findings) findings[f.severity] = (findings[f.severity] ?? 0) + 1;
    return { ...i, status: "done", findings };
  }
  return visit.startedAt ? { ...i, status: "on_site" } : i;
}

export const nextInspectionSerial = (state: { plannedInspections: readonly unknown[] }) =>
  `${LOCAL_TODAY.slice(0, 4)}-${String(NEXT_SERIAL + state.plannedInspections.length).padStart(4, "0")}`;

/** The smallest area a visit is in: its branch's. */
export const inspectionLeaf = (i: Pick<InspectionRecord, "academy" | "branch">): LeafSlot =>
  BASE_ACADEMIES[i.academy].branches[i.branch] ?? BASE_ACADEMIES[i.academy].leaf;

/** Today's visits, in the order of the day (the wall, the overview, the map). */
export const INSPECTIONS_TODAY: readonly InspectionRecord[] = INSPECTION_SEEDS.filter(
  (i) => i.date === LOCAL_TODAY,
);

/** The last visit made to an academy, or `null` when it was never inspected. */
export function lastInspectionOf(academy: AcademyKey): InspectionRecord | null {
  const done = INSPECTION_SEEDS.filter((i) => i.academy === academy && i.status === "done");
  return done.sort(byWhen)[done.length - 1] ?? null;
}

/** The visit an academy has coming: today's first, then the earliest planned one. */
export function nextInspectionOf(
  state: { plannedInspections: readonly StoredInspection[] },
  academy: AcademyKey,
  /** False for an official who may not know of unannounced visits before they happen. */
  seesUnannounced: boolean,
): InspectionRecord | null {
  return (
    allInspections(state).find(
      (i) =>
        i.academy === academy &&
        (i.status === "next" || i.status === "on_site" || i.status === "planned") &&
        i.date >= LOCAL_TODAY &&
        (seesUnannounced || !hiddenUntilArrival(i)),
    ) ?? null
  );
}

/** An unannounced visit still to come: only those who plan inspections know of it. */
export const hiddenUntilArrival = (i: Pick<InspectionRecord, "kind" | "date">) =>
  i.kind === "unannounced" && i.date > LOCAL_TODAY;

/** Checklist items of a visit and how many are already answered by evidence on file. */
export const checklistOf = (i: Pick<InspectionRecord, "kind">) => ({
  items: CHECKLIST.items,
  onFile: i.kind === "follow_up" ? 30 : CHECKLIST.onFile,
});

/**
 * The month's inspection figures of a set of areas: the sample world's, plus the visits planned
 * in the demo for this month.
 */
export function inspectionFigures(
  state: { plannedInspections: readonly StoredInspection[] },
  leaves: readonly LeafSlot[],
): { thisMonth: number; done: number; today: number; unannounced: number } {
  const base = figuresOf(leaves).inspections;
  const added = state.plannedInspections.filter(
    (p) => leaves.includes(inspectionLeaf(p)) && p.date.slice(0, 7) === LOCAL_TODAY.slice(0, 7),
  );
  return {
    thisMonth: base.thisMonth + added.length,
    done: base.done,
    today: base.today + added.filter((p) => p.date === LOCAL_TODAY).length,
    unannounced: base.unannounced + added.filter((p) => p.kind === "unannounced").length,
  };
}
