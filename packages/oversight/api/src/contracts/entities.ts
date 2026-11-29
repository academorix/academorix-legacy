import type {
  AcademyRef,
  AlertLevel,
  Band,
  BandMix,
  ClockTime,
  Count,
  FindingSeverity,
  Idempotent,
  InspectionKind,
  InspectionStatus,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LngLat,
  LocalizedText,
  OfficialRef,
  PersonPicture,
  ReportsThrough,
  SportKey,
  TextRef,
} from "./common";
import type { Delivery } from "./deliveries";
import type { CaseEntry, CaseRow, IssueCaseStepKind } from "./cases";
import type { MapAcademyRow } from "./map";
import type { RequestRow } from "./requests";
import type { AlertDetail } from "./alerts";
import type { AlertSignal, SafetyCount } from "./overview";
import type {
  CredentialKey,
  CredentialStatus,
  RequirementStatus,
  StaffRoleKey,
  StandardKey,
  StandardSource,
  StandardValue,
} from "./academies";
import type { StandardRenewal, StandardVerifier } from "./standards";
import type { VisitKind } from "./visit-kinds";

/*
 * ENTITIES domain: what a side drawer shows when an official presses a point on the map, a row,
 * an alert or a chip. One call, `getEntity({ kind, id })`, answers a summary of that thing with
 * its own can-flags and the things it relates to, so a drawer can open the next one.
 *
 * The same rules as everywhere: an entity outside reach, or of a kind the official's role may
 * not see, answers `not_found` (never `permission_denied`: a drawer address can be shared, and
 * its existence must not leak). No entity carries a child's name. An academy's safety figures
 * are banded; a safeguarding alert names its academy only to the safeguarding role. An
 * unannounced inspection still to come is `not_found` for anyone who does not plan inspections,
 * a case for anyone without the cases section, and a named record request for anyone without the
 * requests section.
 */

export type EntityKind =
  | "academy"
  | "area"
  | "office"
  | "alert"
  | "inspection"
  | "case"
  | "request"
  | "requirement";

export interface EntityRef {
  kind: EntityKind;
  id: string;
}

/** One pillar of an academy's scorecard: points out of its weight. */
export interface PillarScore {
  key:
    | "licensing"
    | "people"
    | "safeguarding"
    | "health_safety"
    | "facilities"
    | "financial"
    | "family";
  points: number;
  weight: number;
  /** True when a gate standard of the pillar is failed (the band is the lowest whatever the score). */
  gateFailed: boolean;
}

export interface AcademyEntity {
  kind: "academy";
  academy: AcademyRef;
  areaId: string;
  officeId: string;
  place?: LocalizedText;
  sports: readonly SportKey[];
  /** `null` for an applicant with no athletes yet. */
  athletes: Count | null;
  branches: readonly { id: string; name: LocalizedText; areaId: string; at: LngLat }[];
  reportsThrough: ReportsThrough;
  selfDeclared: boolean;
  licence: { number: string; status: LicenceStatus; validTo?: IsoDate; date?: IsoDate };
  band: Band;
  score: number | null;
  /** For a provisional academy: days of data so far, and the day its score arrives. */
  provisional?: { daysOfData: number; scoreOn: IsoDate };
  /** The date its figures are from, when its last report is late. */
  figuresFrom?: IsoDate;
  /** `null` until the academy is scored. */
  pillars: readonly PillarScore[] | null;
  staff: { total: number; fullyVerified: number } | null;
  open: { findings: number; cases: number; requests: number; alerts: number };
  /** Incidents reported in 12 months, as a banded count: never a child, never a detail. */
  incidents12Months: SafetyCount;
  /** The same incidents by kind, each banded. Never who, never where in a venue. */
  incidentsByKind: Record<"injury" | "illness" | "behaviour" | "nearMiss", SafetyCount>;
  lastInspection: {
    id?: string;
    date: IsoDate;
    findings: Partial<Record<FindingSeverity, number>>;
  } | null;
  nextInspection: { id: string; date: IsoDate; time: ClockTime; kind: InspectionKind } | null;
  /** Things a drawer can open from here. */
  related: readonly EntityRef[];
  can: { openPage: boolean; planInspection: boolean; requestRecords: boolean };
}

/** An office or an area: its figures, its academies and its heat value. */
export interface PlaceEntity {
  kind: "area" | "office";
  id: string;
  name: LocalizedText;
  /** For an area: its level in the geography. */
  level?: number;
  /** For an area: the office that covers it. For an office: the areas it covers. */
  officeId?: string;
  areaIds?: readonly string[];
  centre: LngLat;
  figures: {
    academies: number;
    licensed: number;
    expiringIn30Days: number;
    athletes: Count;
    bands: BandMix;
    medianScore: number;
    staffVerifiedPct: number;
    openAlerts: number;
    inspectionsDue: number;
    openFindings: number;
    openCases: number;
    incidents30Days: SafetyCount;
    concerns30Days: SafetyCount;
  };
  /** Athletes per 1,000 children here, as the heat map shows it; `tooFew` when it may not be shown. */
  participation: { kind: "value"; per1000: number } | { kind: "tooFew" };
  /** The academies the official may open by name, lowest band first, and how many there are in all. */
  academies: { items: readonly MapAcademyRow[]; total: number };
}

export interface AlertEntity {
  kind: "alert";
  id: string;
  /** The alert's number as the authority writes it. */
  number: string;
  level: AlertLevel;
  signal: AlertSignal;
  /** `null` when the alert names no academy, or this official may not know which. */
  academy: AcademyRef | null;
  areaId: string | null;
  params: Readonly<Record<string, string | number>>;
  since: IsoDateTime;
  restricted: boolean;
  assignedTo: OfficialRef | null;
  acknowledged: { by: OfficialRef; at: IsoDateTime } | null;
  /** Set once the alert was dismissed. A dismissed alert still opens for the officials who may. */
  dismissed: {
    by: OfficialRef;
    at: IsoDateTime;
    reason: "handled_in_case" | "figures_wrong" | "not_a_risk" | "other";
  } | null;
  /** The rule, figures, history and story of the signal. */
  detail: AlertDetail;
  related: readonly EntityRef[];
  can: {
    acknowledge: boolean;
    assign: boolean;
    planInspection: boolean;
    openCase: boolean;
    dismiss: boolean;
  };
}

export interface InspectionEntity {
  kind: "inspection";
  id: string;
  /** The visit's number as the authority writes it. */
  number: string;
  academy: AcademyRef;
  branch: { id: string; name: LocalizedText; areaId: string; at: LngLat };
  inspectionKind: InspectionKind;
  /** The kind in the nine of `VISIT_KINDS` (`inspectionKind` is the older vocabulary). */
  visitKind?: VisitKind;
  /** The version of the kind's checklist pack the visit takes, or took. */
  packVersion?: number;
  date: IsoDate;
  time: ClockTime;
  inspector: OfficialRef;
  status: InspectionStatus;
  /** Findings recorded, by severity. Empty until the visit is done. */
  findings: Partial<Record<FindingSeverity, number>>;
  /** Checklist items, and how many are already answered by evidence on file. */
  checklist: { items: number; onFile: number };
  /** False for an unannounced visit: the academy learns of it when the inspector arrives. */
  noticeToAcademy: boolean;
  related: readonly EntityRef[];
}

/** A case, for a drawer: where it stands, its latest steps and what the ladder allows next. */
export interface CaseEntity extends Omit<CaseRow, "canOpen"> {
  kind: "case";
  pillar: PillarScore["key"];
  academyStanding: {
    band: Band;
    score: number | null;
    gateFailed: boolean;
    licenceNumber: string;
    licenceStatus: LicenceStatus;
  };
  /** The last three entries of the timeline, oldest first. */
  latest: readonly CaseEntry[];
  nextSteps: readonly IssueCaseStepKind[];
  related: readonly EntityRef[];
  can: { openPage: boolean; issueStep: boolean };
}

/** A named record request, for a drawer: where it stands. The record itself is never here. */
export interface RequestEntity extends Omit<RequestRow, "can"> {
  kind: "request";
  related: readonly EntityRef[];
  can: { openPage: boolean; approve: boolean; decline: boolean; openView: boolean };
}

/**
 * One requirement of an academy, for a drawer (board CcEntityDrawersP1): a standard of the pack in
 * force as it stands for one academy, and for one branch where the standard is asked per branch.
 * Its id is `<academy id>~<standard key>`, with `~<branch id>` after it for a branch. It carries
 * the standard, who checks it, what it costs the pillar now, the evidence as a figure of adults,
 * teams or branches (never children), the adults whose credential it waits on, and what happens if
 * it is still open when its date comes. Outside the academy's reach it is `not_found`.
 */
export interface RequirementEntity {
  kind: "requirement";
  id: string;
  academy: AcademyRef;
  standardKey: StandardKey;
  /** The address of the standard's page (`/standards/:standardId`). */
  standardId: string;
  pillar: PillarScore["key"];
  packVersion: string;
  status: RequirementStatus;
  source: StandardSource;
  renewal: StandardRenewal;
  verifiers: readonly StandardVerifier[];
  gate: boolean;
  branch?: { id: string; name: LocalizedText };
  /** A line under the title: "13 of 14 valid", "sent 10 Nov". */
  detail?: TextRef;
  /** When the academy was asked and the day it is due, while it is the academy's to do. */
  asked?: IsoDate;
  due?: IsoDate;
  /** The nightly run its figures are from. */
  workedOutAt: IsoDateTime;
  /** What it costs now: points off its pillar. `null` while the academy has no score. */
  effect: { pointsOff: number; weight: number } | null;
  /** The measure, when the standard has one the server can tell. */
  evidence: StandardValue | null;
  /** The adults a credential-based standard waits on, the ones that need something first. */
  people: readonly {
    staffId: string;
    name: LocalizedText;
    initials: string;
    picture?: PersonPicture;
    roleKey: StaffRoleKey;
    branchId?: string;
    credential: CredentialKey;
    status: CredentialStatus;
    date?: IsoDate;
    /** The last four characters of a reference. The full reference never leaves the academy. */
    maskedReference?: string;
  }[];
  /** What happens if it is still open on `becomesOn`: a minor finding with a corrective action. */
  corrective: { becomesOn: IsoDate } | null;
  /** The last reminder sent from here. */
  reminded: { on: IsoDate; by: OfficialRef; deliveries?: readonly Delivery[] } | null;
  related: readonly EntityRef[];
  can: { openAcademy: boolean; openStandard: boolean; remind: boolean };
}

export type EntityView =
  | AcademyEntity
  | PlaceEntity
  | AlertEntity
  | InspectionEntity
  | CaseEntity
  | RequestEntity
  | RequirementEntity;

export interface EntitiesApi {
  /** A summary of one thing, for a drawer. Outside reach or role: `not_found`. */
  getEntity(ref: EntityRef): Promise<EntityView>;
  /**
   * Reminds the academy of a requirement that is its to do (once a day for each). Recorded in the
   * demo's state; nothing is sent. `failed_precondition` `not_open` when the requirement needs
   * nothing from the academy, `already_reminded` when one went today.
   */
  remindRequirement(
    input: { requirementId: string } & Idempotent,
  ): Promise<{ remindedOn: IsoDate; deliveries: readonly Delivery[] }>;
}
