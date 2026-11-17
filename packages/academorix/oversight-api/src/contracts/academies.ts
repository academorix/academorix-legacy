import type {
  AcademyRef,
  Band,
  ClockTime,
  Count,
  FindingSeverity,
  Idempotent,
  InspectionKind,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LngLat,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  PersonPicture,
  Rate,
  ReportsThrough,
  SportKey,
  TextRef,
} from "./common";
import type { PillarScore } from "./entities";
import type { InspectionRow } from "./inspections";
import type { SafetyCount } from "./overview";

/*
 * ACADEMIES domain: the register, one academy's page, its scorecard and its people.
 *
 * - The register and the page are levels A and B: public register facts, compliance status and
 *   the evidence an academy sent. Athletes are a `Count`, never a list.
 * - The scorecard is level B and C. A standard's value is about adults, documents, sessions or
 *   teams; a safeguarding standard carries counts and times only, banded for everyone but the
 *   safeguarding role.
 * - People is level B, adults only: the staff an academy named for the coach register, each
 *   credential's status, dates and the last characters of a reference. Never the result itself.
 * - An academy outside reach answers `not_found`, the same as an id that does not exist.
 *
 * Where an answer carries a `TextRef` or a `...Key`, the words are in the app's catalogue; the
 * keys a server may send are listed in `OVERSIGHT_TEXT_KEYS` (./text-keys.ts).
 */

// ---------------------------------------------------------------------------------------------
// The register
// ---------------------------------------------------------------------------------------------

/**
 * The licence filter of the register: one status, or one of the two groups its figures count
 * (`any_licensed`: licensed, with conditions or expiring; `paused_or_suspended`).
 */
export type RegisterLicenceFilter = LicenceStatus | "any_licensed" | "paused_or_suspended";

/**
 * What the register can be ordered by. Never a number about children: an order by a count would
 * give away a count the caller may not see.
 */
export type RegisterSortKey = "band" | "name" | "licenceExpiry" | "lastInspection";

export interface AcademiesQuery extends PageQuery {
  /** Absent: `band`, lowest band first, then lowest score. */
  sort?: RegisterSortKey;
  /** Absent: `asc`. Rows without the value (no expiry date, never inspected) come last. */
  order?: "asc" | "desc";
  /** Part of a name or of a licence number. */
  q?: string;
  /** An office id or an area id inside reach. */
  scope?: string;
  sport?: SportKey;
  band?: Band;
  licenceStatus?: RegisterLicenceFilter;
  reportsThrough?: ReportsThrough;
  /**
   * West, south, east, north in degrees: only academies with a branch inside the box (the map's
   * "In view" list). An academy with no place on the map is not in it. `total` counts the academies
   * in the box. Not four numbers in order, or west east of east, is `invalid_argument` (`bounds`).
   */
  bounds?: readonly [west: number, south: number, east: number, north: number];
  /**
   * `true`: only academies the caller may plan an inspection for (a row's `canPlanInspection`),
   * which is the choice of the "Plan an inspection" sheet. `total` counts them.
   */
  plannable?: boolean;
}

export interface AcademyLicenceSummary {
  number: string;
  status: LicenceStatus;
  validTo?: IsoDate;
  /** For `paused`: until when. For `applicant`: when the application was submitted. */
  date?: IsoDate;
}

export interface RegisterRow {
  academy: AcademyRef;
  /** Two letters for the initials tile. An academy never has a logo here. */
  initials: string;
  areaId: string;
  officeId: string;
  place?: LocalizedText;
  sports: readonly SportKey[];
  /** `null` for an applicant with no athletes yet. */
  athletes: Count | null;
  licence: AcademyLicenceSummary;
  band: Band;
  score: number | null;
  /** True when a gate standard is failed (the band is the lowest whatever the score). */
  gateFailed: boolean;
  lastInspection: { date: IsoDate; findings: Partial<Record<FindingSeverity, number>> } | null;
  /** Findings still open, and how many corrective actions are past their date. */
  openFindings: number;
  openFindingsBySeverity: Partial<Record<FindingSeverity, number>>;
  correctiveOverdue: number;
  reportsThrough: ReportsThrough;
  selfDeclared: boolean;
  /** Items that count half until verified, when `selfDeclared`. */
  selfDeclaredItems?: number;
  /** The date its figures are from, when its last report is late. */
  figuresFrom?: IsoDate;
  /**
   * An approval waits on a case of this academy, and the caller may see cases and that approval
   * (the same rule as the approvals inbox). A flag only: the register never says what for, and a
   * named record request is never part of it.
   */
  approvalPending: boolean;
  canOpen: boolean;
  canPlanInspection: boolean;
}

export type RegisterFigureKey =
  | "all"
  | "licensed"
  | "expiring"
  | "below"
  | "paused_or_suspended"
  | "lapsed"
  | "applicants";

/** One figure of the register's head. Pressing it filters the list with `filter`. */
export interface RegisterFigure {
  key: RegisterFigureKey;
  count: number;
  /** The part of the count its caption names: with conditions, below by a gate. */
  detail?: number;
  filter: Pick<AcademiesQuery, "band" | "licenceStatus">;
}

export interface RegisterSummary {
  workedOutAt: IsoDateTime;
  total: number;
  /** Licensed, with conditions or expiring. */
  licensed: number;
  withConditions: number;
  expiringIn30Days: number;
  belowStandard: number;
  belowByGate: number;
  pausedOrSuspended: number;
  lapsed: number;
  applicants: number;
  reportsThrough: Record<ReportsThrough, number>;
  /** The same numbers in the order of the register's head, each with the filter it applies. */
  figures: readonly RegisterFigure[];
  /** Whether the caller may add an academy to the register (`can.planLicences`). */
  canAdd: boolean;
}

/** What the "Add an academy" sheet needs. */
export interface AddAcademyOptions {
  /** The smallest areas inside the caller's reach, each with the office that covers it. */
  areas: readonly { areaId: string; officeId: string }[];
  sports: readonly SportKey[];
  routes: readonly ReportsThrough[];
  /** The length the academy's name must have, in characters. */
  nameLength: { min: number; max: number };
  /** The application number the next academy takes. */
  nextApplicationNumber: string;
}

export interface AddAcademyInput extends Idempotent {
  /** The academy's name as it will stand on the register. Never a person's name. */
  name: string;
  /** A smallest area inside reach: where its main branch will be. */
  areaId: string;
  /** At least one. */
  sports: readonly SportKey[];
  /** How the academy will send its figures. */
  reportsThrough: ReportsThrough;
}

/** One academy's visits, newest first, as far as the caller may know of them. */
export interface AcademyInspections {
  academy: AcademyRef;
  items: readonly InspectionRow[];
  /** Whether the caller may plan a visit here (`can.planInspections`, and the academy has a licence). */
  canPlan: boolean;
}

/** A note for the officials of the authority, kept on the academy's record. */
export interface AddAcademyNoteInput extends Idempotent {
  academyId: string;
  /** 3 to 500 characters. Never a child's name, a reference to a child or a number that identifies a person. */
  note: string;
}

/** An academy added to the register as an applicant: licence pending, no score, no figures yet. */
export interface AddedAcademy {
  row: RegisterRow;
  /** The application number the academy was given; its licence number once issued is another. */
  applicationNumber: string;
}

// ---------------------------------------------------------------------------------------------
// One academy
// ---------------------------------------------------------------------------------------------

export type PremisesStatus = "approved" | "in_review" | "missing";

export interface AcademyBranch {
  id: string;
  name: LocalizedText;
  areaId: string;
  officeId: string;
  at: LngLat;
  sports: readonly SportKey[];
  /** Athletes training at this branch. */
  athletes: Count | null;
  premises: { status: PremisesStatus; validTo?: IsoDate; sentOn?: IsoDate };
  lastInspection: {
    id: string;
    date: IsoDate;
    findings: Partial<Record<FindingSeverity, number>>;
  } | null;
  nextInspection: { id: string; date: IsoDate; time: ClockTime; kind: InspectionKind } | null;
}

export interface LicenceRenewal {
  /** What happened: the first issue, or a renewal. */
  kind: "first_issue" | "renewal";
  on: IsoDate;
  validTo: IsoDate;
  by: OfficialRef | null;
  /** The application number of the first issue. */
  applicationNumber?: string;
  note?: TextRef;
  /** The branch the note is about. */
  branchId?: string;
}

export interface AcademyLicence extends AcademyLicenceSummary {
  validFrom?: IsoDate;
  /** Empty when the licence carries none. */
  conditions: readonly TextRef[];
  /** A measure in force on the licence, with the case it comes from when the caller may open it. */
  measure?: {
    kind: "pause_new_members" | "suspension";
    until: IsoDate;
    appealInProgress: boolean;
    caseId?: string;
  };
  issuedBy: { officeId: string; official: OfficialRef } | null;
  firstIssued?: IsoDate;
  /** Newest first, ending with the first issue. */
  history: readonly LicenceRenewal[];
  /** When the number, holder and dates were last checked against the licence registry. */
  registryCheckedOn?: IsoDate;
  nextRenewalOpens?: IsoDate;
}

export type RequirementStatus = "approved" | "needs_academy" | "in_review" | "not_yet";

export interface AcademyRequirements {
  /** The standards of the pack in force. */
  total: number;
  approved: number;
  needsAcademy: number;
  inReview: number;
  /** Standards with no evidence yet (a new academy still collecting). */
  notYet: number;
  packVersion: string;
  /** The ones that are not approved, the academy's to-do first. */
  open: readonly {
    /** The requirement's id: opens its drawer (`getEntity({ kind: "requirement" })`). */
    id: string;
    standardKey: StandardKey;
    pillar: PillarScore["key"];
    status: RequirementStatus;
    source: StandardSource;
    detail?: TextRef;
    branchId?: string;
  }[];
}

export type AcademyActivityKind =
  | "figures_received"
  | "inspection_planned"
  | "inspection_done"
  | "credential_expired"
  | "evidence_sent"
  | "case_step"
  | "licence_renewed"
  | "report_late"
  | "application_received"
  | "linked"
  | "official_note";

/** A system event on the academy's record. Notes of officials are not part of this contract yet. */
export interface AcademyActivity {
  id: string;
  kind: AcademyActivityKind;
  at: IsoDateTime;
  params: Readonly<Record<string, string | number>>;
  by?: OfficialRef;
  /** The drawer the entry opens, when there is one. */
  opens?: { kind: "inspection" | "case"; id: string };
  /** For `official_note`: the note as the official wrote it. Only officials ever read it. */
  note?: string;
}

export interface AcademyStaffSummary {
  /** Adults working with children. */
  total: number;
  fullyVerified: number;
  /** With a credential ending within 30 days. */
  expiring: number;
  /** Not verified: they can't be assigned to sessions. */
  notVerified: number;
}

export interface AcademyPage {
  academy: AcademyRef;
  initials: string;
  /** The nightly run its figures are from. */
  workedOutAt: IsoDateTime;
  areaId: string;
  officeId: string;
  /** Every area it has a branch in, the main one first. */
  areaIds: readonly string[];
  place?: LocalizedText;
  sports: readonly SportKey[];
  athletes: Count | null;
  reportsThrough: ReportsThrough;
  selfDeclared: boolean;
  selfDeclaredItems?: number;
  figuresFrom?: IsoDate;
  band: Band;
  score: number | null;
  gateFailed: boolean;
  provisional?: { daysOfData: number; scoreOn: IsoDate };
  /** Six months of scores, oldest first, for the overview's small chart. Empty until scored. */
  scoreHistory: readonly ScoreMonth[];
  pillars: readonly PillarScore[] | null;
  licence: AcademyLicence;
  requirements: AcademyRequirements;
  /** `null` for an applicant. `attention` names the staff whose credential needs something. */
  staff:
    | (AcademyStaffSummary & {
        attention: readonly {
          staffId: string;
          name: LocalizedText;
          initials: string;
          picture?: PersonPicture;
          roleKey: StaffRoleKey;
          branchId?: string;
          credential: CredentialKey;
          status: CredentialStatus;
          date?: IsoDate;
          maskedReference?: string;
        }[];
      })
    | null;
  branches: readonly AcademyBranch[];
  lastInspection: {
    id: string;
    date: IsoDate;
    kind: InspectionKind;
    branchId: string;
    findings: Partial<Record<FindingSeverity, number>>;
  } | null;
  nextInspection: {
    id: string;
    date: IsoDate;
    time: ClockTime;
    kind: InspectionKind;
    branchId: string;
    inspector: OfficialRef;
    checklist: { items: number; onFile: number };
  } | null;
  /** Numbers for the page's tabs. `cases` is `null` for a role without the cases section. */
  counts: { inspections: number; openFindings: number; cases: number | null };
  /** Newest first. */
  activity: readonly AcademyActivity[];
  can: { planInspection: boolean; requestRecords: boolean; openCase: boolean; addNote: boolean };
  /**
   * True for an academy added to the register in the demo: only its head, licence and activity
   * exist until the academy links and sends documents. Its scorecard, people, facilities and
   * shared records answer `not_found`.
   */
  addedHere?: boolean;
}

// ---------------------------------------------------------------------------------------------
// Scorecard
// ---------------------------------------------------------------------------------------------

/** `<pillar>.<standard>`, as the standards pack names it. */
export type StandardKey = `${PillarScore["key"]}.${string}`;

export type StandardSource =
  | "system"
  | "document"
  | "inspection"
  | "survey"
  | "declaration"
  | "registry";

export type StandardStatus =
  | "met"
  | "partly"
  | "not_met"
  | "self_declared"
  | "in_review"
  | "not_applicable";

/**
 * What a standard measured. `of` counts adults, teams, branches, reports or answers, never
 * children. A safeguarding standard adds `safety`: a banded count for everyone but the
 * safeguarding role.
 */
export type StandardValue =
  | {
      kind: "of";
      met: number;
      of: number;
      unit: "staff" | "coaches" | "teams" | "branches" | "reports" | "answers" | "complaints";
    }
  | { kind: "rate"; rate: Rate }
  | { kind: "status"; status: StandardStatus }
  | { kind: "per100"; value: number };

export interface ScorecardStandard {
  key: StandardKey;
  /** The catalogue key suffix of its title (the same as `key`). */
  titleKey: string;
  value: StandardValue;
  /** A second line about the value: "1 expired 31 Oct", "1 in grace to 3 Dec". */
  detail?: TextRef;
  safety?: SafetyCount;
  source: StandardSource;
  verifiedOn: IsoDate;
  /** True when the answer is the academy's own word and counts half until verified. */
  selfDeclared: boolean;
  gate: boolean;
  gateFailed: boolean;
  points: number;
  weight: number;
  /** Absent at full points. For a failed gate, `points` is what ending it gives back. */
  whatWouldRaise?: { textKey: string; points: number; params?: TextRef["params"] };
}

export interface ScorecardPillar extends PillarScore {
  standards: readonly ScorecardStandard[];
  /** "Why this number": where the pillar lost points, and what the academy sees of it. */
  why: {
    lost: number;
    reasons: readonly { standardKey: StandardKey; lost: number }[];
    /** A note of the pillar, such as "counts and times only" for safeguarding. */
    note?: TextRef;
    /** The official who may see what this role may not (exact safeguarding counts). */
    askOfficial?: OfficialRef;
    /** Always true: the academy reads the same explanation on its own scorecard. */
    academySeesTheSame: boolean;
  };
}

export interface ScoreMonth {
  /** The first day of the month. */
  month: IsoDate;
  score: number;
  /** The pack version that came into force this month: its change is labelled as the pack's. */
  packChange?: string;
}

export interface ScorecardView {
  academy: AcademyRef;
  workedOutAt: IsoDateTime;
  band: Band;
  score: number | null;
  pack: { version: string; inForceFrom: IsoDate; standards: number; gates: number };
  /** Oldest first. Empty until the academy is scored. */
  history: readonly ScoreMonth[];
  /** The move since last month, and the pillar that moved most. */
  change?: { points: number; pillar?: PillarScore["key"] };
  /** A provisional academy: no number, no pillars, and what each pillar is waiting for. */
  provisional?: {
    daysOfData: number;
    scoreOn: IsoDate;
    linkedOn: IsoDate;
    pillars: readonly {
      key: PillarScore["key"];
      state: "collecting" | "no_data";
      note: TextRef;
    }[];
  };
  /** The failed gate, shown first: what failed, since when, and what the score would be without it. */
  failedGate?: {
    pillar: PillarScore["key"];
    standardKey: StandardKey;
    foundOn: IsoDate;
    /** The case it is in, when the caller may open cases. */
    caseId?: string;
    ifResolved: { score: number; band: Band };
  };
  /** Self-declared items and what they would be worth verified. */
  selfDeclared?: { items: number; pointsIfVerified: number };
  /** `null` for a provisional academy or an applicant. The pillar with a failed gate is first. */
  pillars: readonly ScorecardPillar[] | null;
}

// ---------------------------------------------------------------------------------------------
// People (adults only)
// ---------------------------------------------------------------------------------------------

export type StaffRoleKey =
  | "owner"
  | "head_coach"
  | "coach"
  | "assistant_coach"
  | "medical"
  | "admin"
  | "front_desk";

export type CredentialKey =
  | "background_check"
  | "coaching_licence"
  | "first_aid"
  | "safeguarding_training";

export type CredentialStatus =
  | "valid"
  | "expiring"
  | "expired"
  | "missing"
  | "in_review"
  | "unverified"
  | "not_required";

export interface StaffCredential {
  status: CredentialStatus;
  /** Valid to, or the day it expired. */
  date?: IsoDate;
  /** When the academy sent it (`in_review`) or its renewal. */
  sentOn?: IsoDate;
  /** The last four characters of a reference. The full reference never leaves the academy. */
  maskedReference?: string;
}

export interface AcademyStaffMember {
  id: string;
  name: LocalizedText;
  initials: string;
  picture?: PersonPicture;
  roleKey: StaffRoleKey;
  branchId?: string;
  joinedOn?: IsoDate;
  /** All required credentials valid. */
  fullyVerified: boolean;
  credentials: Record<CredentialKey, StaffCredential>;
  coachRegister: {
    status: "registered" | "grace" | "not_registered" | "not_required";
    checkedOn?: IsoDate;
    graceTo?: IsoDate;
    appliedOn?: IsoDate;
  };
}

export interface AcademyStaffView {
  academy: AcademyRef;
  summary: AcademyStaffSummary & {
    coaches: number;
    onCoachRegister: number;
    inGrace: number;
    /** Share fully verified; `tooFew` under the authority's rate base. */
    verifiedShare: Rate;
  };
  /** When the staff were last checked against the coach register. */
  registerCheckedOn: IsoDate;
  /** Not verified first, then by name. The sample world names some of an academy's staff. */
  items: readonly AcademyStaffMember[];
  /** How many staff there are in all (`items` may be fewer). */
  total: number;
}

export interface AcademiesApi {
  /** The register: lowest band first. `total` counts every academy in view, named or not. */
  listAcademies(query?: AcademiesQuery): Promise<Page<RegisterRow>>;
  /** The figures of the register's head, each with the filter it applies. */
  getRegisterSummary(query?: { scope?: string }): Promise<RegisterSummary>;
  /** One academy's page. Outside reach: `not_found`. */
  getAcademy(query: { academyId: string }): Promise<AcademyPage>;
  /** One academy's visits (the page's Inspections tab). Outside reach: `not_found`. */
  getAcademyInspections(query: { academyId: string }): Promise<AcademyInspections>;
  /**
   * Adds a note for the authority's officials to the academy's activity. The academy never sees
   * it. `not_found` outside reach; `invalid_argument` with field `note` for a note of the wrong
   * length or one the server recognises as holding a person (a reference to a child, a number
   * that identifies someone, an email address). Answers the activity entry. Audited.
   */
  addAcademyNote(input: AddAcademyNoteInput): Promise<AcademyActivity>;
  /**
   * What the "Add an academy" sheet needs. Needs `can.planLicences`.
   *
   * @deprecated Read `getRegistrationOptions` (APPLICATIONS): the same areas, sports, routes and name
   * length. Kept for `addAcademy`'s own tests, which also read the next application number.
   */
  getAddAcademyOptions(): Promise<AddAcademyOptions>;
  /**
   * Adds an academy to the register as an applicant (licence pending, no score). Needs
   * `can.planLicences`; `invalid_argument` with field details (`name`, `areaId`, `sports`,
   * `reportsThrough`); `failed_precondition` with reason `academy_exists` (the register already
   * has an academy of this name). Answers the new register row. Audited.
   */
  addAcademy(input: AddAcademyInput): Promise<AddedAcademy>;
  getScorecard(query: { academyId: string }): Promise<ScorecardView>;
  /** The staff an academy named for the coach register. Adults only. */
  listAcademyStaff(query: { academyId: string }): Promise<AcademyStaffView>;
}
