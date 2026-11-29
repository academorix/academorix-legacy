import type {
  AcademyRef,
  Band,
  ClockTime,
  Idempotent,
  Revisioned,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  TextRef,
} from "./common";
import type { StandardKey } from "./academies";
import type { PendingApprovalAnswer } from "./approvals";
import type { AppealStatus } from "./appeals";
import type { PillarScore } from "./entities";

/*
 * CASES domain: every suspected breach from the first notice to closure.
 *
 * - A case never names a child and never holds a record about one: those are reached only
 *   through a named record request (level D), which is another domain.
 * - The timeline is append-only. Nothing is edited or deleted; a correction is a new entry.
 * - Four eyes: a fine reference and a measure need a second approver who holds the approver
 *   capability and is not the official who issues the step. Where the authority governs an action
 *   with an approval chain (`contracts/approvals.ts`), `issueCaseStep` does not apply the step: it
 *   answers `pending_approval`, the case shows the step in `pendingSteps` (state
 *   `pending_approval`, nothing in the timeline, the ladder, the register or the fine), and the
 *   step is applied once, by the server, when the last approver says yes.
 * - A fine lives in the government's own fines system. A case keeps its reference, amount and
 *   status only; the amount is integer minor units in the profile's `fineCurrency`.
 * - A case outside reach, or for a role without the cases section, is `not_found`.
 */

/** Where a case stands on the authority's ladder. */
export type CaseLadderStep = "notice" | "warning" | "fine_reference" | "measure";

/** The latest thing that happened to a case. */
export type CaseStep = "opened" | CaseLadderStep | "appeal" | "closed";

export type CaseOrigin = "finding" | "alert" | "requirement" | "complaint";

export type CaseDeadlineKind =
  | "notice_ends"
  | "corrective_ends"
  | "reply_due"
  | "report_due"
  | "fine_due"
  | "measure_ends"
  | "appeal_decision";

export interface CaseDeadline {
  kind: CaseDeadlineKind;
  date: IsoDate;
  /** True when the date is behind the server's clock. */
  passed: boolean;
}

export interface CaseMeasure {
  kind: "pause_new_members" | "suspension";
  until: IsoDate;
}

export interface CaseRow {
  /** The case number as the authority writes it; also its id. */
  id: string;
  /** The catalogue key suffix of the case's one-line title. */
  titleKey: string;
  academy: AcademyRef;
  areaId: string;
  officeId: string;
  place?: LocalizedText;
  standardKey: StandardKey;
  /** True when the standard is a gate. */
  gate: boolean;
  origin: CaseOrigin;
  opened: IsoDate;
  step: CaseStep;
  /** The highest ladder step issued so far. `null` for a case only opened. */
  ladderStep: CaseLadderStep | null;
  measure?: CaseMeasure;
  appeal?: { status: "in_progress" | "late"; decisionDue?: IsoDate };
  nextDeadline: CaseDeadline | null;
  /** The line under the deadline: "2 actions overdue", "No reply". */
  note?: TextRef;
  owner: OfficialRef;
  /**
   * An approval waits on this case (a governed step or its closing). The case's page and
   * `CaseView.pendingApprovalId` say which; a row only says it waits, never what for.
   */
  approvalPending: boolean;
  canOpen: boolean;
}

export interface CasesQuery extends PageQuery {
  /** An office id or an area id inside reach. */
  scope?: string;
  /**
   * Absent: every open case. A ladder step: open cases standing there. `appeal`: cases with an
   * appeal. `closed`: cases closed this year. `opened`: open cases with no step issued yet.
   */
  step?: CaseStep;
  ownerId?: string;
  /** Only this academy's cases (the academy page's Cases tab). Outside reach: an empty list. */
  academyId?: string;
  /**
   * Matches the case number, the academy's name or its licence number. Never a person: no
   * official's, coach's or child's name is searched.
   */
  search?: string;
}

/**
 * The figures of the head of the list. They follow the query's own narrowing (`scope`, `ownerId`,
 * `academyId`, `search`) and never its `step` or page: with an owner, an academy or words, each
 * figure counts exactly the rows its tab lists (a tile's number is the number of rows it opens);
 * without them the figures are the whole view's, which also counts cases the list cannot name.
 */
export interface CasesSummary {
  open: number;
  byStep: Record<CaseLadderStep, number>;
  /** Appeals in progress. */
  appeals: number;
  measuresInForce: number;
  /** How the measures in force split: pauses on new members, and suspensions of activities. */
  measureKinds: { pause_new_members: number; suspension: number };
  /** Appeals filed after their window that wait for the committee chair to accept or decline. */
  lateAppeals: number;
  /** Open cases opened here that no step has been issued on yet (they count in `open`). */
  notStarted: number;
  closedThisYear: number;
}

/** Cases as a page, with the figures of the head. `total` counts every case in view, named or not. */
export interface CasesPage extends Page<CaseRow> {
  summary: CasesSummary;
  canIssueSteps: boolean;
  /**
   * Who owns a case in the query's `scope`, before `ownerId`, `step` and `search` narrow it (so the
   * owner filter does not shrink to the one chosen): the choices of the Owner filter, by name.
   */
  owners: readonly OfficialRef[];
}

export type CaseEntryKind =
  | "finding"
  | "opened"
  | CaseLadderStep
  | "recheck"
  | "deadline"
  | "appeal"
  | "evidence"
  | "committee"
  | "inspection"
  | "closed";

export type CaseActor =
  | { kind: "official"; official: OfficialRef }
  | { kind: "academy" }
  | { kind: "system" };

/** A document of a case, by name only: opening one is the evidence domain's signed link. */
export interface CaseDocument {
  kind: "inspection_report" | "measure_decision" | "appeal_grounds" | "credential_renewal";
  reference?: string;
  pages?: number;
  /** The last four characters of a credential's reference. */
  maskedReference?: string;
}

export interface CaseFine {
  /** The reference in the government's fines system. */
  reference: string;
  amountMinor: number;
  /** ISO 4217: the profile's `fineCurrency`. */
  currency: string;
  status: "unpaid" | "paid" | "contested";
  dueOn?: IsoDate;
}

export interface CaseEntry {
  id: string;
  kind: CaseEntryKind;
  at: IsoDateTime;
  /** True for a step of the ladder (the "Steps only" filter). */
  isStep: boolean;
  /** The sample world's entries carry a catalogue key; a step issued here carries `reason`. */
  text?: TextRef;
  /** What the official wrote. The academy reads it word for word; never a child's name. */
  reason?: string;
  by: CaseActor;
  /** When the step was issued, when it waited for its approver. */
  issuedAt?: IsoDateTime;
  /** The second official of a warning, a fine reference or a measure. */
  approvedBy?: OfficialRef;
  approvedAt?: IsoDateTime;
  /** The appeal committee. */
  members?: readonly OfficialRef[];
  documents: readonly CaseDocument[];
  note?: TextRef;
  /** The branch the entry is about. */
  branch?: { id: string; name: LocalizedText };
  inspectionId?: string;
  fine?: CaseFine;
  measure?: CaseMeasure;
  /** The day a notice or a warning must be answered by. */
  correctiveBy?: IsoDate;
}

export interface CaseView {
  /** Changes on every write to the case (a step, an appeal, a corrective action added). Send it back with `issueCaseStep`. */
  revision: string;
  id: string;
  titleKey: string;
  academy: AcademyRef;
  areaId: string;
  officeId: string;
  place?: LocalizedText;
  academyStanding: {
    band: Band;
    score: number | null;
    gateFailed: boolean;
    licenceNumber: string;
    licenceStatus: LicenceStatus;
  };
  origin: CaseOrigin;
  /** The inspection the case was opened from. */
  openedFromInspection?: { id: string; number: string };
  opened: IsoDateTime;
  openedBy: OfficialRef;
  owner: OfficialRef;
  step: CaseStep;
  ladderStep: CaseLadderStep | null;
  measure?: CaseMeasure;
  appeal?: {
    /** The appeal's own reference (`AP-2026-004`), also the page `/cases/:caseId/appeal`. */
    id: string;
    status: AppealStatus;
    filedOn: IsoDate;
    decisionDue?: IsoDate;
    hearing?: { date: IsoDate; time: ClockTime };
  };
  fine?: CaseFine;
  nextDeadline: CaseDeadline | null;
  /** Every date the case runs to, nearest first. */
  deadlines: readonly CaseDeadline[];
  standard: {
    key: StandardKey;
    gate: boolean;
    pillar: PillarScore["key"];
    /** The pillar's points now, when the academy is scored. */
    pillarPoints?: { points: number; weight: number };
  };
  /** The authority's own law, in its own words. */
  legal: { pack: LocalizedText; packVersion: string; references: readonly LocalizedText[] };
  /** Oldest first. Append-only. */
  timeline: readonly CaseEntry[];
  /** What the public register shows because of this case. Never the fine, the notice or the score. */
  publicRegister: {
    licenceStatus: LicenceStatus;
    band: Band;
    measure?: CaseMeasure;
    appealInProgress: boolean;
    shownSince?: IsoDateTime;
  };
  /** The steps the ladder allows next. Empty for a closed case. */
  nextSteps: readonly IssueCaseStepKind[];
  /**
   * Steps asked for and waiting for approval, oldest first (at most one at a time: another step
   * is refused with reason `approval_pending` until it is decided). Empty where nothing governs.
   */
  pendingSteps: readonly PendingCaseStep[];
  /**
   * The approval that waits on this case now (a governed step, or closing it), or `null`. At most
   * one: a second write is refused with `approval_pending` until it is decided. It opens as
   * `/approvals?sheet=approval&ref=<id>`.
   */
  pendingApprovalId: string | null;
  /** Which steps need a second approver here. */
  approverNeededFor: readonly IssueCaseStepKind[];
  /** Officials who may be the second approver of this official's step (never the caller). */
  approvers: readonly OfficialRef[];
  can: { issueStep: boolean; approve: boolean };
}

export type IssueCaseStepKind = CaseLadderStep | "close";

/**
 * A step that waits for its approvers. It is not in the timeline, the ladder, the public register
 * or the fine: those change only when the approval is applied.
 */
export interface PendingCaseStep {
  approvalId: string;
  kind: IssueCaseStepKind;
  state: "pending_approval";
  requestedBy: OfficialRef;
  requestedAt: IsoDateTime;
  /** The words the official wrote for the academy. */
  reason: string;
  /** After this an undecided approval expires and the step is never applied. */
  expiresAt: IsoDateTime;
}

export interface IssueCaseStepInput extends Idempotent, Revisioned {
  caseId: string;
  kind: IssueCaseStepKind;
  /** 20 to 500 characters. The academy reads it word for word. */
  reason: string;
  /** For a notice or a warning: 7, 14 or 30. */
  correctivePeriodDays?: number;
  /** Required for a fine reference and a measure; checked whenever it is given. */
  secondApproverId?: string;
  /** For a fine reference: what the fines system issued. */
  fineReference?: { reference: string; amountMinor: number; dueOn?: IsoDate };
  /** For a measure. */
  measure?: CaseMeasure;
}

/** The standard a new case is opened on, as the pack in force names it. */
export interface OpenCaseStandard {
  key: StandardKey;
  pillar: PillarScore["key"];
  /** True when the standard is a gate. */
  gate: boolean;
}

/** What the academy's own record offers as grounds for a case: an open requirement or a gate. */
export interface OpenCaseSuggestion {
  standardKey: StandardKey;
  origin: CaseOrigin;
  detail?: TextRef;
  /** True when a case is already open on this academy and standard (opening it again is refused). */
  hasOpenCase: boolean;
}

export interface OpenCaseOptions {
  /** Academies in reach that can have a case (not an applicant). */
  academies: readonly {
    academy: AcademyRef;
    areaId: string;
    officeId: string;
    place?: LocalizedText;
  }[];
  /** The standards of the pack in force. */
  standards: readonly OpenCaseStandard[];
  origins: readonly CaseOrigin[];
  /** Grounds the chosen academy's record offers, open requirements and the failed gate first. */
  suggestions: readonly OpenCaseSuggestion[];
  /** Officials who may own the case: the caller first, then the others in reach who may issue steps. */
  owners: readonly OfficialRef[];
  /** The approval chain the case will follow, as the authority's law has it. */
  chain: {
    /** The ladder steps that need a second approver, and who is never that approver. */
    secondApproverFor: readonly CaseLadderStep[];
    /** How many different people a step with a second approver needs. */
    differentPeople: number;
  };
  /** The length the grounds must have, in characters. */
  groundsLength: { min: number; max: number };
}

export interface OpenCaseInput extends Idempotent {
  academyId: string;
  standardKey: StandardKey;
  origin: CaseOrigin;
  /** 20 to 500 characters, in the official's words. Never a child's name. */
  grounds: string;
  /** The official who will own the case. Absent: the official opening it. */
  ownerId?: string;
}

export interface CasesApi {
  /** Cases in reach, in the order they were opened, with the figures of the head. */
  listCases(query?: CasesQuery): Promise<CasesPage>;
  getCase(query: { caseId: string }): Promise<CaseView>;
  /**
   * Appends a step. Needs `can.issueCaseSteps`. `invalid_argument` with field details for the
   * reason, the period, the fine or the measure; `failed_precondition` with reason
   * `approver_required`, `same_approver`, `approver_not_allowed`, `step_not_allowed` or
   * `case_closed`, or `approval_pending` while an earlier step of the case waits for approval.
   * Where the authority governs the step with an approval chain the answer is a
   * `PendingApprovalAnswer` (`outcome: "pending_approval"`) and **nothing is applied**; send the
   * approvers' decisions through `decideApproval`. With a step needing a second approver the
   * named `secondApproverId` fills the chain's first approving step (`approver_not_allowed` when
   * their role does not).
   */
  issueCaseStep(input: IssueCaseStepInput): Promise<CaseView | PendingApprovalAnswer>;
  /** What the "Open a case" sheet needs. `academyId` adds the grounds that academy's record offers. */
  getOpenCaseOptions(query?: { academyId?: string }): Promise<OpenCaseOptions>;
  /**
   * Opens a case with no step issued yet (the ladder starts from the owner's first step). Needs
   * `can.issueCaseSteps`; `not_found` for an academy outside reach; `invalid_argument` with field
   * details for the standard, the origin, the grounds or the owner; `failed_precondition` with
   * reason `no_licence_yet` (an applicant has no case), `case_exists` (an open case on this
   * standard) or `owner_not_allowed` (the owner cannot issue steps in this academy's area).
   * Answers the case as it stands. Audited; the academy sees it the moment it is opened.
   */
  openCase(input: OpenCaseInput): Promise<CaseView>;
}
