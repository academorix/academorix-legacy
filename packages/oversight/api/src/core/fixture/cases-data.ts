import type { StandardKey } from "../../contracts/academies";
import type {
  CaseDeadlineKind,
  CaseEntryKind,
  CaseLadderStep,
  CaseMeasure,
  CaseOrigin,
  IssueCaseStepKind,
} from "../../contracts/cases";
import type { AppealAgainst } from "../../contracts/appeals";
import type { LicenceStatus, TextRef } from "../../contracts/common";
import {
  appealOf,
  appealPending,
  type AppealDocumentSeed,
  type AppealStanding,
  type StoredAppeals,
} from "./appeals-data";
import {
  BASE_ACADEMIES,
  LOCAL_TODAY,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import { figuresOf } from "./figures";

/*
 * The cases of the sample world that are about a named academy (the other open cases exist as
 * counts only, in ./figures.ts). The first is board CcCase, entry by entry. A case never names a
 * child. Steps issued in the demo are kept in `FixtureState.caseSteps` and appended to a case's
 * timeline; nothing here is ever edited.
 */

export interface CaseDocumentSeed {
  kind: "inspection_report" | "measure_decision" | "appeal_grounds" | "credential_renewal";
  /** A serial; the authority's prefix is added (inspection or measure decision). */
  serial?: string;
  pages?: number;
  maskedReference?: string;
}

export interface CaseEntrySeed {
  kind: CaseEntryKind;
  /** Local time of the sample world. */
  at: string;
  text: TextRef;
  by: OfficialKey | "academy" | "system";
  issuedAt?: string;
  approver?: OfficialKey;
  approvedAt?: string;
  members?: readonly OfficialKey[];
  documents?: readonly CaseDocumentSeed[];
  note?: TextRef;
  /** What an official wrote when they opened the case in the demo (the academy reads it). */
  reason?: string;
  /** Index of the academy's branch the entry is about. */
  branch?: number;
  inspectionId?: string;
  fine?: { serial: string; amountMinor: number; status: "unpaid" | "paid"; dueOn: string };
  measure?: CaseMeasure;
  correctiveBy?: string;
}

export interface CaseSeed {
  serial: string;
  academy: AcademyKey;
  standard: StandardKey;
  origin: CaseOrigin;
  titleKey: string;
  opener: OfficialKey;
  owner: OfficialKey;
  ladder: CaseLadderStep | null;
  closedOn?: string;
  measure?: CaseMeasure;
  /** When the measure went on the public register. */
  shownSince?: string;
  appeal?: {
    /** The appeal's serial; the authority's prefix is added. */
    serial: string;
    /** The step appealed. */
    against: AppealAgainst;
    status: "in_progress" | "late";
    filedOn: string;
    filedAt: string;
    decisionDue?: string;
    hearing?: { date: string; time: string };
    /** The academy's grounds, as a sentence of the catalogue. */
    grounds: TextRef;
    documents: readonly AppealDocumentSeed[];
  };
  deadline?: { kind: CaseDeadlineKind; date: string };
  /** Further dates the case runs to. */
  otherDeadlines?: readonly { kind: CaseDeadlineKind; date: string }[];
  note?: TextRef;
  openedFromInspection?: string;
  entries: readonly CaseEntrySeed[];
}

const LICENSING = "licensing" as const;
const CHAIR = "chair" as const;

export const CASE_SEEDS: readonly CaseSeed[] = [
  {
    serial: "2026-027",
    academy: "karate",
    standard: "people.background_check",
    origin: "finding",
    titleKey: "coach_without_background_check",
    opener: "inspector_b",
    owner: LICENSING,
    ladder: "measure",
    measure: { kind: "pause_new_members", until: "2027-02-14" },
    shownSince: "2026-11-04T10:16:00",
    appeal: {
      serial: "2026-004",
      against: "measure",
      status: "in_progress",
      filedOn: "2026-11-06",
      filedAt: "13:02",
      decisionDue: "2026-12-06",
      hearing: { date: "2026-12-02", time: "10:00" },
      grounds: { key: "karate_renewed_check" },
      documents: [
        { kind: "appeal_grounds", pages: 3, on: "2026-11-06" },
        {
          kind: "credential_renewal",
          maskedReference: "4QX9",
          on: "2026-11-06",
          note: { key: "waiting_in_queue", params: { days: 7 } },
        },
        { kind: "coach_checks", on: "2026-11-07", note: { key: "no_child_named" } },
      ],
    },
    deadline: { kind: "appeal_decision", date: "2026-12-06" },
    otherDeadlines: [
      { kind: "fine_due", date: "2026-12-04" },
      { kind: "measure_ends", date: "2027-02-14" },
    ],
    note: { key: "hearing_on", params: { date: "2026-12-02" } },
    openedFromInspection: "ins_2026_0311",
    entries: [
      {
        kind: "finding",
        at: "2026-10-21T10:20:00",
        text: { key: "finding.coach_without_background_check", params: { severity: "critical" } },
        by: "inspector_b",
        inspectionId: "ins_2026_0311",
        documents: [{ kind: "inspection_report", serial: "2026-0311" }],
      },
      {
        kind: "opened",
        at: "2026-10-21T11:40:00",
        text: { key: "opened.from_critical_finding" },
        by: "inspector_b",
        note: { key: "note.coach_taken_off_sessions", params: { time: "12:30" } },
      },
      {
        kind: "notice",
        at: "2026-10-22T09:00:00",
        text: { key: "notice.show_background_checks", params: { days: 7 } },
        by: LICENSING,
        correctiveBy: "2026-10-29",
        note: { key: "note.opened_by_owner", params: { at: "2026-10-22T09:41:00" } },
      },
      {
        kind: "recheck",
        at: "2026-10-29T14:00:00",
        text: { key: "recheck.coach_still_assigned", params: { sessions: 2 } },
        by: "inspector_b",
        note: { key: "note.notice_ended_no_check" },
      },
      {
        kind: "measure",
        at: "2026-11-04T10:15:00",
        text: { key: "measure.pause_new_members", params: { until: "2027-02-14" } },
        by: LICENSING,
        issuedAt: "2026-11-03T16:20:00",
        approver: CHAIR,
        approvedAt: "2026-11-04T10:15:00",
        measure: { kind: "pause_new_members", until: "2027-02-14" },
        documents: [{ kind: "measure_decision", serial: "2026-014" }],
        note: { key: "note.on_register_at_once", params: { at: "2026-11-04T10:16:00" } },
      },
      {
        kind: "fine_reference",
        at: "2026-11-04T10:40:00",
        text: { key: "fine.recorded" },
        by: LICENSING,
        approver: CHAIR,
        approvedAt: "2026-11-04T10:40:00",
        fine: {
          serial: "2026-11873",
          amountMinor: 1_000_000,
          status: "unpaid",
          dueOn: "2026-12-04",
        },
        note: { key: "note.fine_kept_as_reference" },
      },
      {
        kind: "appeal",
        at: "2026-11-06T13:02:00",
        text: { key: "appeal.filed" },
        by: "academy",
        documents: [
          { kind: "appeal_grounds", pages: 3 },
          { kind: "credential_renewal", maskedReference: "4QX9" },
        ],
        note: {
          key: "note.appeal_in_window",
          params: { windowEnds: "2026-12-04", decisionDue: "2026-12-06" },
        },
      },
      {
        kind: "evidence",
        at: "2026-11-07T08:15:00",
        text: { key: "evidence.background_check_sent" },
        by: "academy",
        documents: [{ kind: "credential_renewal", maskedReference: "4QX9" }],
        note: { key: "note.gate_stays_until_verified", params: { days: 7 } },
      },
      {
        kind: "committee",
        at: "2026-11-09T09:30:00",
        text: { key: "committee.formed", params: { date: "2026-12-02", time: "10:00" } },
        by: "system",
        members: ["safeguarding", "inspector_c", "analyst"],
      },
    ],
  },
  {
    serial: "2026-031",
    academy: "falcons",
    standard: "health_safety.sessions_within_ratio",
    origin: "alert",
    titleKey: "sessions_below_ratio",
    opener: LICENSING,
    owner: LICENSING,
    ladder: "warning",
    appeal: {
      serial: "2026-005",
      against: "warning",
      status: "late",
      filedOn: "2026-11-13",
      filedAt: "19:48",
      grounds: { key: "falcons_assistant_coach" },
      documents: [
        { kind: "appeal_grounds", pages: 2, on: "2026-11-13" },
        { kind: "session_counts", on: "2026-11-13", note: { key: "tuesday_counts" } },
      ],
    },
    deadline: { kind: "corrective_ends", date: "2026-11-11" },
    note: { key: "actions_overdue", params: { count: 2 } },
    entries: [
      {
        kind: "opened",
        at: "2026-10-14T09:10:00",
        text: { key: "opened.from_alert" },
        by: LICENSING,
      },
      {
        kind: "notice",
        at: "2026-10-14T09:30:00",
        text: { key: "notice.run_within_ratio", params: { days: 7 } },
        by: LICENSING,
        correctiveBy: "2026-10-21",
      },
      {
        kind: "warning",
        at: "2026-10-28T11:00:00",
        text: { key: "warning.run_within_ratio", params: { days: 14 } },
        by: LICENSING,
        approver: CHAIR,
        approvedAt: "2026-10-28T11:00:00",
        correctiveBy: "2026-11-11",
      },
      {
        kind: "deadline",
        at: "2026-11-11T23:59:00",
        text: { key: "deadline.corrective_actions_passed", params: { count: 2 } },
        by: "system",
      },
      {
        kind: "appeal",
        at: "2026-11-13T15:20:00",
        text: { key: "appeal.filed_late" },
        by: "academy",
        note: { key: "note.late_appeal_waits" },
      },
      {
        kind: "inspection",
        at: `${LOCAL_TODAY}T17:30:00`,
        text: { key: "inspection.unannounced_recheck" },
        by: "inspector_c",
        inspectionId: "ins_today_4",
        note: { key: "note.not_shown_until_arrival" },
      },
    ],
  },
  {
    serial: "2026-036",
    academy: "dunes",
    standard: "health_safety.equipment_checks",
    origin: "requirement",
    titleKey: "pool_checks_not_logged",
    opener: "inspector_c",
    owner: "inspector_c",
    ladder: "warning",
    deadline: { kind: "corrective_ends", date: "2026-11-24" },
    openedFromInspection: undefined,
    entries: [
      {
        kind: "opened",
        at: "2026-10-26T09:00:00",
        text: { key: "opened.from_requirement" },
        by: "inspector_c",
      },
      {
        kind: "notice",
        at: "2026-10-26T09:20:00",
        text: { key: "notice.log_equipment_checks", params: { days: 14 } },
        by: "inspector_c",
        correctiveBy: "2026-11-09",
      },
      {
        kind: "warning",
        at: "2026-11-10T15:00:00",
        text: { key: "warning.log_equipment_checks", params: { days: 14 } },
        by: "inspector_c",
        approver: LICENSING,
        approvedAt: "2026-11-10T15:40:00",
        correctiveBy: "2026-11-24",
        inspectionId: "ins_2026_0325",
      },
    ],
  },
  {
    serial: "2026-039",
    academy: "football_portal",
    standard: "facilities.premises_approved",
    origin: "requirement",
    titleKey: "branch_without_premises_approval",
    opener: LICENSING,
    owner: LICENSING,
    ladder: "notice",
    deadline: { kind: "notice_ends", date: "2026-11-13" },
    note: { key: "no_reply" },
    entries: [
      {
        kind: "opened",
        at: "2026-11-03T08:00:00",
        text: { key: "opened.from_requirement" },
        by: LICENSING,
        branch: 1,
        note: { key: "note.premises_overdue_since", params: { date: "2026-10-01" } },
      },
      {
        kind: "notice",
        at: "2026-11-03T08:10:00",
        text: { key: "notice.send_premises_approval", params: { date: "2026-11-13" } },
        by: LICENSING,
        branch: 1,
        correctiveBy: "2026-11-13",
        note: { key: "note.opened_no_reply", params: { at: "2026-11-04T10:22:00" } },
      },
      {
        kind: "deadline",
        at: "2026-11-13T23:59:00",
        text: { key: "deadline.notice_ended_no_reply" },
        by: "system",
      },
    ],
  },
  {
    serial: "2026-042",
    academy: "volleyball",
    standard: "licensing.reports_on_time",
    origin: "alert",
    titleKey: "report_not_sent",
    opener: LICENSING,
    owner: LICENSING,
    ladder: "notice",
    deadline: { kind: "report_due", date: "2026-11-20" },
    note: { key: "report_late", params: { days: 9 } },
    entries: [
      {
        kind: "opened",
        at: "2026-11-10T08:30:00",
        text: { key: "opened.from_alert" },
        by: LICENSING,
      },
      {
        kind: "notice",
        at: "2026-11-10T09:00:00",
        text: { key: "notice.send_report", params: { date: "2026-11-20" } },
        by: LICENSING,
        correctiveBy: "2026-11-20",
      },
    ],
  },
  {
    serial: "2026-044",
    academy: "ace_tennis",
    standard: "safeguarding.training_coverage",
    origin: "alert",
    titleKey: "training_renewal_overdue",
    opener: LICENSING,
    owner: LICENSING,
    ladder: "notice",
    deadline: { kind: "reply_due", date: "2026-11-27" },
    note: { key: "training_renewal_overdue", params: { count: 1 } },
    entries: [
      {
        kind: "opened",
        at: "2026-11-13T09:40:00",
        text: { key: "opened.from_alert" },
        by: LICENSING,
      },
      {
        kind: "notice",
        at: "2026-11-13T10:00:00",
        text: { key: "notice.renew_training", params: { date: "2026-11-27" } },
        by: LICENSING,
        correctiveBy: "2026-11-27",
      },
    ],
  },
  {
    serial: "2026-009",
    academy: "gymnastics",
    standard: "facilities.findings_closed_in_time",
    origin: "requirement",
    titleKey: "findings_not_closed",
    opener: "inspector_b",
    owner: LICENSING,
    ladder: "notice",
    closedOn: "2026-03-18",
    entries: [
      {
        kind: "opened",
        at: "2026-02-09T10:00:00",
        text: { key: "opened.from_requirement" },
        by: "inspector_b",
      },
      {
        kind: "notice",
        at: "2026-02-10T09:00:00",
        text: { key: "notice.close_findings", params: { days: 30 } },
        by: LICENSING,
        correctiveBy: "2026-03-12",
      },
      {
        kind: "closed",
        at: "2026-03-18T11:00:00",
        text: { key: "closed.corrected" },
        by: LICENSING,
      },
    ],
  },
];

/** A step issued in the demo, as it is kept in storage. */
export interface StoredCaseStep {
  kind: IssueCaseStepKind;
  /** Local time of the sample world. */
  at: string;
  by: OfficialKey;
  approver?: OfficialKey;
  reason: string;
  correctiveBy?: string;
  fine?: { reference: string; amountMinor: number; dueOn: string };
  measure?: CaseMeasure;
}

/** A case opened in the demo: no step yet; the sample world's own cases are never edited. */
export interface StoredOpenedCase {
  /** The case's serial in the year (`2026-045`); the authority's prefix is added. */
  serial: string;
  academy: AcademyKey;
  standard: StandardKey;
  origin: CaseOrigin;
  /** The official's own words. Never a child's name. */
  grounds: string;
  opener: OfficialKey;
  owner: OfficialKey;
  /** Local time of the sample world. */
  at: string;
}

type Stored = {
  caseSteps: Record<string, readonly StoredCaseStep[]>;
  appeals?: StoredAppeals;
  /** Cases opened in the demo, oldest first (absent in a demo stored before they existed). */
  openedCases?: readonly StoredOpenedCase[];
};

/** The first serial the demo gives a case it opens: the sample world's own go up to 044. */
export const FIRST_OPENED_SERIAL = 45;

const OPENED_TEXT = {
  finding: "opened.from_finding",
  alert: "opened.from_alert",
  requirement: "opened.from_requirement",
  complaint: "opened.from_complaint",
} as const;

/** A case opened in the demo, as a seed: its title is its standard, its one entry the opening. */
function openedSeed(o: StoredOpenedCase): CaseSeed {
  return {
    serial: o.serial,
    academy: o.academy,
    standard: o.standard,
    origin: o.origin,
    titleKey: o.standard,
    opener: o.opener,
    owner: o.owner,
    ladder: null,
    entries: [
      {
        kind: "opened",
        at: o.at,
        text: { key: OPENED_TEXT[o.origin] },
        by: o.opener,
        reason: o.grounds,
      },
    ],
  };
}

/** The sample world's cases followed by the ones opened in the demo. */
export function seedsOf(state: Stored): readonly CaseSeed[] {
  const opened = state.openedCases ?? [];
  return opened.length ? [...CASE_SEEDS, ...opened.map(openedSeed)] : CASE_SEEDS;
}

/** Whether a case was opened in the demo (the sample figures do not count it). */
export const wasOpenedHere = (state: Stored, serial: string) =>
  (state.openedCases ?? []).some((o) => o.serial === serial);

/** The steps the ladder allows after each standing (steps need not run in order, but never back). */
const NEXT: Record<"opened" | CaseLadderStep, readonly IssueCaseStepKind[]> = {
  opened: ["notice", "warning", "measure", "close"],
  notice: ["warning", "fine_reference", "measure", "close"],
  warning: ["fine_reference", "measure", "close"],
  fine_reference: ["measure", "close"],
  measure: ["fine_reference", "close"],
};

export interface CaseStanding {
  seed: CaseSeed;
  ladder: CaseLadderStep | null;
  closed: boolean;
  closedOn?: string;
  measure?: CaseMeasure;
  deadline?: { kind: CaseDeadlineKind; date: string };
  note?: TextRef;
  issued: readonly StoredCaseStep[];
  nextSteps: readonly IssueCaseStepKind[];
  /** The appeal as it stands: the sample world's, or one filed in the demo. */
  appeal?: AppealStanding;
}

const RANK: Record<CaseLadderStep, number> = {
  notice: 1,
  warning: 2,
  fine_reference: 3,
  measure: 4,
};

/** The highest step still standing once a step is set aside: the others, in the seed and issued. */
function highestWithout(seed: CaseSeed, issued: readonly StoredCaseStep[], gone: CaseLadderStep) {
  const kinds = [
    ...seed.entries.map((e) => e.kind),
    ...issued.map((s) => (s.kind === "close" ? "closed" : s.kind)),
  ].filter((k): k is CaseLadderStep => k in RANK && k !== gone);
  return kinds.sort((a, b) => RANK[b] - RANK[a])[0] ?? null;
}

/** A case as it stands now: the sample world's, moved by the steps issued in the demo. */
export function caseStanding(state: Stored, seed: CaseSeed): CaseStanding {
  const issued = state.caseSteps[seed.serial] ?? [];
  let ladder = seed.ladder;
  let closedOn = seed.closedOn;
  let measure = seed.measure;
  let deadline = seed.deadline;
  let note = seed.note;
  for (const step of issued) {
    note = undefined;
    if (step.kind === "close") {
      closedOn = step.at.slice(0, 10);
      deadline = undefined;
      continue;
    }
    ladder = step.kind;
    if (step.kind === "measure" && step.measure) {
      measure = step.measure;
      deadline = { kind: "measure_ends", date: step.measure.until };
    } else if (step.kind === "fine_reference" && step.fine)
      deadline = { kind: "fine_due", date: step.fine.dueOn };
    else if (step.correctiveBy)
      deadline = {
        kind: step.kind === "notice" ? "notice_ends" : "corrective_ends",
        date: step.correctiveBy,
      };
  }
  const appeal = appealOf(state, seed);
  // A decision that stands moves the case: a varied measure ends on its new day, a step set aside
  // no longer stands (the case goes back to the highest step that does).
  const decision = appeal?.status === "decided" ? appeal.decision : undefined;
  if (decision && appeal) {
    note = undefined;
    if (decision.outcome === "vary" && measure && decision.newEnd) {
      measure = { kind: measure.kind, until: decision.newEnd };
      deadline = { kind: "measure_ends", date: decision.newEnd };
    } else if (decision.outcome === "set_aside") {
      if (appeal.against === "measure") {
        measure = undefined;
        ladder = highestWithout(seed, issued, "measure");
        deadline = seed.otherDeadlines?.find((d) => d.kind === "fine_due");
      } else {
        ladder = highestWithout(seed, issued, "warning");
        deadline = undefined;
      }
    } else if (measure) deadline = { kind: "measure_ends", date: measure.until };
    else deadline = undefined;
  }
  const closed = closedOn !== undefined;
  return {
    seed,
    ladder,
    closed,
    closedOn,
    measure: closed ? undefined : measure,
    deadline,
    note,
    issued,
    appeal,
    nextSteps: closed ? [] : NEXT[ladder ?? "opened"],
  };
}

/**
 * What an academy's licence shows once an appeal's decision stands (the public register and the
 * academy's page read it): a varied measure ends on its new day, a set-aside one is gone.
 */
export function licenceAfterAppeal(
  state: Stored,
  academy: AcademyKey,
): { status?: LicenceStatus; date?: string } | null {
  for (const seed of CASE_SEEDS) {
    if (seed.academy !== academy) continue;
    const c = caseStanding(state, seed);
    const d = c.appeal?.status === "decided" ? c.appeal.decision : undefined;
    if (!d || c.appeal?.against !== "measure") continue;
    if (d.outcome === "set_aside") return { status: "licensed" };
    if (d.outcome === "vary" && d.newEnd) return { date: d.newEnd };
  }
  return null;
}

export const caseLeaf = (seed: CaseSeed): LeafSlot => BASE_ACADEMIES[seed.academy].leaf;

/** The open cases of one academy. */
export function openCasesOf(state: Stored, academy: AcademyKey): CaseStanding[] {
  return seedsOf(state)
    .filter((c) => c.academy === academy)
    .map((c) => caseStanding(state, c))
    .filter((c) => !c.closed);
}

const BUCKET = {
  notice: "notice",
  warning: "warning",
  fine_reference: "fineReference",
  measure: "measure",
} as const;

export interface CaseFigures {
  open: number;
  /** Cases opened in the demo with no step yet (they are part of `open`). */
  notStarted: number;
  notice: number;
  warning: number;
  fineReference: number;
  measure: number;
  appeals: number;
  closedThisYear: number;
}

/**
 * The case counts of a set of areas: the sample world's, moved by the steps issued in the demo
 * (a step moves its case from one count to the next; a closed case leaves "open").
 */
export function caseFigures(state: Stored, leaves: readonly LeafSlot[]): CaseFigures {
  const out = { ...figuresOf(leaves).cases };
  let notStarted = 0;
  // A case opened in the demo is not in the sample figures: it counts where it stands now.
  for (const o of state.openedCases ?? []) {
    const seed = seedsOf(state).find((s) => s.serial === o.serial)!;
    if (!leaves.includes(caseLeaf(seed))) continue;
    const now = caseStanding(state, seed);
    if (now.closed) out.closedThisYear += 1;
    else if (now.ladder) out[BUCKET[now.ladder]] += 1;
    else notStarted += 1;
  }
  for (const seed of CASE_SEEDS) {
    if (!state.caseSteps[seed.serial]?.length || !leaves.includes(caseLeaf(seed))) continue;
    const now = caseStanding(state, seed);
    if (seed.closedOn) continue;
    if (seed.ladder) out[BUCKET[seed.ladder]] = Math.max(0, out[BUCKET[seed.ladder]] - 1);
    if (now.closed) {
      out.closedThisYear += 1;
      if (seed.appeal?.status === "in_progress") out.appeals = Math.max(0, out.appeals - 1);
    } else if (now.ladder) out[BUCKET[now.ladder]] += 1;
  }
  // Appeals: a decided one leaves the count; one accepted, or filed in time, in the demo joins it.
  for (const seed of CASE_SEEDS) {
    if (!leaves.includes(caseLeaf(seed)) || caseStanding(state, seed).closed) continue;
    const a = caseStanding(state, seed).appeal;
    if (!a) continue;
    const counted = appealPending(a);
    const was = seed.appeal ? seed.appeal.status === "in_progress" : false;
    if (was && !counted) out.appeals = Math.max(0, out.appeals - 1);
    if (!was && counted) out.appeals += 1;
  }
  return {
    ...out,
    notStarted,
    open: out.notice + out.warning + out.fineReference + out.measure + notStarted,
  };
}
