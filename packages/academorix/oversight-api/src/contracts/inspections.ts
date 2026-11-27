import type {
  AcademyRef,
  Band,
  ClockTime,
  FindingSeverity,
  Idempotent,
  Revisioned,
  InspectionKind,
  InspectionStatus,
  IsoDate,
  LicenceStatus,
  LngLat,
  LocalizedText,
  OfficialRef,
  TextRef,
} from "./common";
import type { ChecklistModuleRef, ChecklistPackRef, ModuleChanges } from "./checklist-packs";
import type { NoticeRule, VisitKind } from "./visit-kinds";

/*
 * INSPECTIONS domain: the calendar, planning a visit and the list of academies due by risk.
 *
 * - A visit is at a branch an academy published: a place, never a home.
 * - An unannounced visit still to come is known only to officials who plan inspections; for
 *   everyone else it is not in a list and its drawer is `not_found`.
 * - Planning needs `can.planInspections` (`permission_denied` without it) and an academy inside
 *   reach (`not_found`). The tablet copy of a checklist holds facilities, staff statuses and
 *   documents: nothing about children.
 */

export interface InspectionRow {
  id: string;
  /** The visit's number as the authority writes it. */
  number: string;
  academy: AcademyRef;
  branch: { id: string; name: LocalizedText; areaId: string; at: LngLat };
  officeId: string;
  kind: InspectionKind;
  /** The kind in the nine of `VISIT_KINDS` (`kind` is the older vocabulary, kept for what uses it). */
  visitKind?: VisitKind;
  /** The version of the kind's checklist pack the visit takes, or took (it keeps the version in force on its day). */
  packVersion?: number;
  date: IsoDate;
  time: ClockTime;
  inspector: OfficialRef;
  status: InspectionStatus;
  /** Findings recorded, by severity. Empty until the visit is done. */
  findings: Partial<Record<FindingSeverity, number>>;
  /** Findings recorded, all severities: the server adds it up. */
  findingsTotal: number;
  /** False for an unannounced visit: the academy learns of it when the inspector arrives. */
  noticeToAcademy: boolean;
  /** Who planned it, for a visit planned here. */
  plannedBy?: OfficialRef;
  /** Something to sort out before the day. */
  problem?: "clash" | "inspector_on_leave" | "branch_closed";
}

export interface InspectionsQuery {
  from: IsoDate;
  to: IsoDate;
  /** An office id or an area id inside reach. */
  scope?: string;
  inspectorId?: string;
  kind?: InspectionKind;
  /** Only visits of this kind, in the nine of `VISIT_KINDS` (`kind` is the older vocabulary). */
  visitKind?: VisitKind;
}

export interface InspectorLoad {
  inspector: OfficialRef;
  officeIds: readonly string[];
  /** Visits in the period asked for. */
  visits: number;
  onSiteNow: boolean;
  /** Days away that touch the period. */
  leave: readonly { from: IsoDate; to: IsoDate }[];
}

export interface InspectionsView {
  from: IsoDate;
  to: IsoDate;
  today: IsoDate;
  /** Oldest first: by day, then by time, the id breaking a tie. */
  items: readonly InspectionRow[];
  /** Counted over the period and the scope, before the inspector and kind filters. */
  summary: { total: number; done: number; today: number; unannounced: number };
  /** "To sort out": a clash, an inspector on leave, a branch that is closed that day. */
  problems: readonly {
    kind: NonNullable<InspectionRow["problem"]>;
    date: IsoDate;
    inspector: OfficialRef;
    inspectionIds: readonly string[];
    leave?: { from: IsoDate; to: IsoDate };
  }[];
  inspectors: readonly InspectorLoad[];
  canPlan: boolean;
}

/** What a kind of visit means for the academy. */
export interface InspectionKindOption {
  kind: InspectionKind;
  /** Working days of notice the academy gets; 0 for none. `null` when the kind sets none. */
  noticeWorkingDays: number | null;
  noticeToAcademy: boolean;
  /** The catalogue key suffix of the line under the kind. */
  consequenceKey: string;
}

/** What a kind of visit means for the academy, in the nine of `VISIT_KINDS` (never `mystery`: it has its own call). */
export interface VisitKindOption {
  kind: VisitKind;
  notice: NoticeRule;
  /** Working days of notice the academy gets; 0 for none, `null` when the kind sets none. */
  noticeWorkingDays: number | null;
  noticeToAcademy: boolean;
  /** The catalogue key suffix of the line under the kind (`oversight.consequence.<key>`). */
  consequenceKey: string;
}

/** Something the planner should know about a choice that is still allowed. */
export type PlanWarning = "same_inspector_in_a_row" | "branch_closed" | "measure_in_force";

export interface InspectionPlanOptions {
  /** Changes whenever a visit is planned for this academy. Send it back with `planInspection`. */
  revision: string;
  academy: AcademyRef;
  today: IsoDate;
  standing: {
    band: Band;
    score: number | null;
    gateFailed: boolean;
    licenceStatus: LicenceStatus;
    /** A measure in force: planning is still allowed, and the visit is added to its case. */
    measure?: { kind: "pause_new_members" | "suspension"; until: IsoDate; caseId?: string };
    appealDecisionDue?: IsoDate;
    /** Why this academy is on the risk list, when it is. */
    risk?: readonly TextRef[];
  };
  branches: readonly {
    id: string;
    name: LocalizedText;
    areaId: string;
    officeId: string;
    lastInspected: IsoDate | null;
    /** A visit already planned at this branch. */
    planned: { id: string; date: IsoDate; time: ClockTime } | null;
    /** Days the academy marked this branch as closed. */
    closedOn: readonly { date: IsoDate; reasonKey: string }[];
  }[];
  kinds: readonly InspectionKindOption[];
  /** The nine kinds of visit with the notice rule of each (`kinds` is the older list). */
  visitKinds?: readonly VisitKindOption[];
  /**
   * The authority's rule for how often one inspector goes to one academy in a row: the most visits, and
   * whether planning one more is refused (`too_many_in_a_row`) or only warned (`same_inspector_in_a_row`).
   */
  rotation?: { maxInARow: number; enforced: boolean };
  /** Inspectors who may be sent to this academy, with what they already have. */
  inspectors: readonly {
    inspector: OfficialRef;
    officeIds: readonly string[];
    /** The inspector declared a conflict of interest with this academy: they are not sent. */
    conflict?: boolean;
    /** How many of this academy's last visits they made in a row (the authority's limit is in `VisitRules`). */
    inARow?: number;
    /** Their visits from today on: the day's load and the free days are read from these. */
    visits: readonly { id: string; date: IsoDate; time: ClockTime; areaId: string }[];
    leave: readonly { from: IsoDate; to: IsoDate }[];
    visitsThisMonth: number;
  }[];
  /** Open findings a follow-up would re-check. Never a child, never a detail of one. */
  openFindings: readonly {
    severity: FindingSeverity;
    count: number;
    raisedOn: IsoDate;
    caseId?: string;
  }[];
  /** The checklist a visit takes from the pack in force. */
  checklist: { packVersion: string; items: number; onFile: number; onSite: number };
  /** How long a visit takes, in minutes: an inspector is busy for that long. */
  visitMinutes: number;
}

export interface PlanInspectionInput extends Idempotent, Revisioned {
  academyId: string;
  branchId: string;
  /** The older kind. Send `visitKind` instead; one of the two is needed (`visitKind` wins). */
  kind?: InspectionKind;
  /**
   * The kind of visit, in the nine of `VISIT_KINDS`. It picks the checklist: the system proposes the pack
   * from the academy's facts and the supervisor may change modules with a reason (`modules`). `mystery`
   * is `invalid_argument` here (`planMysteryVisit`).
   */
  visitKind?: VisitKind;
  /** Modules added or removed from the proposed pack, each with a reason (10 to 500 characters). */
  modules?: ModuleChanges;
  /**
   * Whether the academy is told before the visit, for a kind whose rule is `either` (`VISIT_KIND_RULES`): absent,
   * it is told. `invalid_argument` at `notice` for a kind whose rule is fixed.
   */
  notice?: "announced" | "unannounced";
  date: IsoDate;
  time: ClockTime;
  inspectorId: string;
}

export interface PlannedInspection {
  inspection: InspectionRow;
  noticeToAcademy: boolean;
  /** The day the academy is told, when it is told before the visit. */
  academyToldOn?: IsoDate;
  /** True when the academy has a measure in force or a suspended licence. */
  measureInForce: boolean;
  /** The case the visit was added to, when the caller may open cases. */
  addedToCaseId?: string;
  /** True when the academy marked the branch as closed that day. */
  branchClosed: boolean;
  /** The kind of visit planned, in the nine of `VISIT_KINDS`. */
  visitKind?: VisitKind;
  /** The pack the visit pinned (the proposal with the supervisor's changes). */
  pack?: ChecklistPackRef;
  /** The pack the system proposed, before the changes. */
  proposedPack?: ChecklistPackRef;
  /** Each change the supervisor made, with who and why. */
  changedModules?: readonly ChecklistModuleRef[];
  warnings?: readonly PlanWarning[];
}

export type RiskLevel = "high" | "medium" | "low";

export interface RiskRow {
  academy: AcademyRef;
  areaId: string;
  officeId: string;
  level: RiskLevel;
  /** Why, most serious first. */
  reasons: readonly TextRef[];
  lastInspected: IsoDate | null;
  /** The next visit this official may know of. */
  next: { id: string; date: IsoDate; time: ClockTime } | null;
  canPlan: boolean;
}

export interface InspectionsApi {
  /** The calendar's visits of a period. */
  listInspections(query: InspectionsQuery): Promise<InspectionsView>;
  /** What the plan drawer needs for one academy. Needs `can.planInspections`. */
  getInspectionPlanOptions(query: { academyId: string }): Promise<InspectionPlanOptions>;
  /**
   * Plans a visit. `failed_precondition` with reason `inspector_busy`, `inspector_on_leave`,
   * `conflict_of_interest` or `no_licence_yet`; `invalid_argument` for a date in the past, a branch of
   * another academy, a module that is unknown or cannot be removed, or a reason that names a person.
   */
  planInspection(input: PlanInspectionInput): Promise<PlannedInspection>;
  /** "Due by risk": academies in reach, the riskiest first. */
  getRiskList(query?: { scope?: string }): Promise<readonly RiskRow[]>;
}
