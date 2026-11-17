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
  /** Inspectors who may be sent to this academy, with what they already have. */
  inspectors: readonly {
    inspector: OfficialRef;
    officeIds: readonly string[];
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
  kind: InspectionKind;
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
   * Plans a visit. `failed_precondition` with reason `inspector_busy`, `inspector_on_leave` or
   * `no_licence_yet`; `invalid_argument` for a date in the past or a branch of another academy.
   */
  planInspection(input: PlanInspectionInput): Promise<PlannedInspection>;
  /** "Due by risk": academies in reach, the riskiest first. */
  getRiskList(query?: { scope?: string }): Promise<readonly RiskRow[]>;
}
