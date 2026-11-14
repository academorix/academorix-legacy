import type { StandardKey } from "../contracts/academies";
import type {
  CaseDeadlineKind,
  CaseEntryKind,
  CaseLadderStep,
  CaseMeasure,
  CaseOrigin,
  IssueCaseStepKind,
} from "../contracts/cases";
import type { TextRef } from "../contracts/common";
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
    status: "in_progress" | "late";
    filedOn: string;
    decisionDue?: string;
    hearing?: { date: string; time: string };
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
      status: "in_progress",
      filedOn: "2026-11-06",
      decisionDue: "2026-12-06",
      hearing: { date: "2026-12-02", time: "10:00" },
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
    appeal: { status: "late", filedOn: "2026-11-13" },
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

type Stored = { caseSteps: Record<string, readonly StoredCaseStep[]> };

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
    nextSteps: closed ? [] : NEXT[ladder ?? "opened"],
  };
}

export const caseLeaf = (seed: CaseSeed): LeafSlot => BASE_ACADEMIES[seed.academy].leaf;

/** The open cases of one academy. */
export function openCasesOf(state: Stored, academy: AcademyKey): CaseStanding[] {
  return CASE_SEEDS.filter((c) => c.academy === academy)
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
  return {
    ...out,
    open: out.notice + out.warning + out.fineReference + out.measure,
  };
}
