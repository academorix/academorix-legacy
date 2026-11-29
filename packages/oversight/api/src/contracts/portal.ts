import type {
  AcademyRef,
  AgeBand,
  Band,
  Count,
  FindingSeverity,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LocalizedText,
  Page,
  PageQuery,
  PersonPicture,
  SportKey,
  TextRef,
} from "./common";
import type { AppealDocument, AppealOutcome, AppealStatus, AppealAgainst } from "./appeals";
import type { CaseEntry, CaseMeasure } from "./cases";
import type { Authority } from "./session";

/*
 * PORTAL domain: the free portal an academy that does not run on Academorix reports through.
 * The academy's owner signs in with the authority's own scheme (not part of this contract: the
 * portal's session names the academy, and no request carries an academy id).
 *
 * The portal never accepts a child's name. An academy enters true counts, small ones included;
 * suppression happens on receipt, and the answer shows what the authority will see.
 */

export type PortalRequirementStatus = "needs_you" | "in_review" | "self_declared" | "approved";

export interface PortalRequirement {
  standardKey: string;
  pillar: string;
  status: PortalRequirementStatus;
  detail: TextRef;
  action?: "upload" | "send_document" | "send_proof";
}

export interface PortalReportStatus {
  period: { from: IsoDate; to: IsoDate };
  dueOn: IsoDate;
  daysLeft: number;
  /** `open` until sent; `in_review` once the authority has received it. */
  status: "open" | "in_review";
  sent?: { at: IsoDateTime; signedBy: string; reference: string };
}

export interface PortalHome {
  authority: Authority;
  academy: AcademyRef & {
    areaId: string;
    sports: readonly SportKey[];
    branches: number;
    licence: { number: string; status: LicenceStatus; validTo?: IsoDate };
    /** An academy sees its own band and score. */
    band: Band;
    score: number | null;
    /** Answers that count half until the authority checks them. */
    selfDeclared: number;
    registerSlug: string;
  };
  /** The adult signed in. */
  owner: {
    name: LocalizedText;
    initials: string;
    picture?: PersonPicture;
    role: "owner";
    verified: boolean;
  };
  nextReport: PortalReportStatus;
  lastReport: {
    period: { from: IsoDate; to: IsoDate };
    sentOn: IsoDate;
    acceptedOn: IsoDate | null;
  };
  requirements: {
    packVersion: string;
    total: number;
    needsYou: number;
    inReview: number;
    selfDeclared: number;
    items: readonly PortalRequirement[];
  };
  findings: readonly {
    id: string;
    severity: FindingSeverity;
    title: TextRef;
    branch: LocalizedText;
    inspectionDate: IsoDate;
    replyBy: IsoDate;
  }[];
  licence: {
    renewalOpens: IsoDate;
    branches: readonly { name: LocalizedText; premises: "approved" | "in_review" }[];
  };
  documents: readonly {
    id: string;
    /** `OVERSIGHT_TEXT_KEYS.portalDocument` */
    titleKey: string;
    branch?: LocalizedText;
    sentOn: IsoDate;
    status: "in_review" | "approved" | "accepted";
  }[];
  workedOutAt: IsoDateTime;
  /** Whether to show the quiet note that this report fills itself inside Academorix. */
  academorixNote: boolean;
}

export interface PortalAthleteRow {
  sport: SportKey;
  ageBand: AgeBand;
  girls: number;
  boys: number;
}

export type PortalCredentialKey =
  | "background_check"
  | "coaching_licence"
  | "first_aid"
  | "safeguarding_training";

export interface PortalStaffFigures {
  total: number;
  fullyVerified: number;
  /** Staff holding each credential in date. */
  credentials: Record<PortalCredentialKey, number>;
}

export type PortalIncidentFigures = Record<"injury" | "illness" | "behaviour" | "nearMiss", number>;

export interface PortalReportForm {
  period: { from: IsoDate; to: IsoDate };
  dueOn: IsoDate;
  status: PortalReportStatus["status"];
  steps: readonly ("athletes" | "staff" | "incidents" | "declaration")[];
  /** The table to fill, with the numbers of the last report (or the one already sent). */
  athletes: {
    sports: readonly SportKey[];
    ageBands: readonly AgeBand[];
    agesOn: IsoDate;
    rows: readonly PortalAthleteRow[];
    total: number;
  };
  staff: PortalStaffFigures;
  incidents: { since: IsoDate; byKind: PortalIncidentFigures };
  declaration: { signer: LocalizedText; role: "owner"; takenOn: IsoDate };
  /** The floor under which the authority sees "fewer than" instead of a number. */
  floor: number;
}

export interface SubmitPortalReportInput extends Idempotent {
  /** True numbers, small ones included: rows of sport and age band, and their total. */
  athletes: { rows: readonly PortalAthleteRow[]; total: number };
  staff: PortalStaffFigures;
  incidents: PortalIncidentFigures;
  declaration: { confirmed: true; signedBy: string };
  /**
   * The CSV the figures came from (an upload of purpose `portal_import`, `clean`). The server
   * reads it: a column that could hold a person refuses the report whole
   * (`failed_precondition`, reason `names_not_accepted`, field `importFileId`, with the `column`);
   * a header that lacks a column of the form (`sport,age_band,girls,boys`) or repeats rows is a
   * typed field error too (`PortalReportRefusal`). The receipt names the file.
   */
  importFileId?: string;
  /**
   * The period the figures are for, as the form named it (`getPortalReportForm().period`). Absent:
   * the form's own. A period that is not the form's is `out_of_period`.
   */
  period?: { from: IsoDate; to: IsoDate };
}

/**
 * Why `submitPortalReport` refuses a report, one per field error (`ApiError.details[].reason`, with
 * `row` and `column` for an uploaded CSV; `row` 1 is its header). The first one is also the
 * error's own `reason`.
 */
export type PortalReportRefusal =
  /** A field or a CSV column could hold a person: the report is refused whole. */
  | "names_not_accepted"
  /** The CSV's header lacks a column of the form (`column` names it), or has one the form does not know. */
  | "bad_header"
  /** A sport and age band appears twice (in the table, `row` is its place; in the CSV, its line). */
  | "duplicate_rows"
  /** The figures are for another period than the form's (a `period` field, or a `period` column of the CSV). */
  | "out_of_period";
export const PORTAL_REPORT_REFUSALS: readonly PortalReportRefusal[] = [
  "names_not_accepted",
  "bad_header",
  "duplicate_rows",
  "out_of_period",
];

/** The columns of the portal's CSV (a `period` column is optional). */
export const PORTAL_IMPORT_COLUMNS = ["sport", "age_band", "girls", "boys"] as const;

/**
 * One case against the academy signed in to the portal, and what it may do about it. Counts and
 * statuses only: no official is named, nothing about the committee.
 */
export interface PortalCase {
  caseId: string;
  caseTitleKey: string;
  /** The step the case stands at (`opened`, `notice`, `warning`, ...), and whether it is closed. */
  step: string | null;
  closed: boolean;
  /** The step an appeal may be filed against, and whether the window is still open. `null`: none. */
  appealable: {
    step: AppealAgainst;
    issuedOn: IsoDate;
    windowEndsOn: IsoDate;
    open: boolean;
  } | null;
  /** The academy's appeal against it, when one was filed. */
  appeal: { status: AppealStatus; filedOn: IsoDate } | null;
}

/**
 * The academy's view of its appeal: its own grounds and documents, the hearing, and the decision
 * with its reasons word for word once it stands. The committee's members and each one's confirmation
 * are the officials' (`getAppeal`), never sent here.
 */
export interface PortalAppeal {
  /** `AP-2026-004`. */
  appealId: string;
  caseId: string;
  caseTitleKey: string;
  status: AppealStatus;
  filed: { on: IsoDate; at: string };
  against: { step: AppealAgainst; issuedOn: IsoDate; entry: CaseEntry; measure?: CaseMeasure };
  window: { days: number; endsOn: IsoDate; onTime: boolean; daysLate: number };
  grounds: { text?: string; ref?: TextRef };
  documents: readonly AppealDocument[];
  hearing: { date: IsoDate; time: string; held: boolean } | null;
  decisionDue: IsoDate;
  /** A late appeal's ruling: accepted or declined, with the reason the academy reads. */
  lateRuling: { outcome: "accepted" | "declined"; reason: string; at: IsoDateTime } | null;
  /** Present once the decision stands. */
  decision: {
    outcome: AppealOutcome;
    newEnd?: IsoDate;
    reasons: string;
    decidedAt: IsoDateTime;
    reference: string;
  } | null;
}

export interface FileAppealAsAcademyInput extends Idempotent {
  caseId: string;
  /** 20 to 1000 characters. The academy's own words; never a child's name. */
  grounds: string;
  /**
   * The uploaded files (purpose `appeal_document`, at most 5, each `clean`), uploaded in the
   * portal session. `not_found` for a file that is not this academy's.
   */
  documentFileIds?: readonly string[];
}

/** What the authority will see of the athletes table: suppressed on receipt. */
export interface PortalSuppressedTable {
  ageBands: readonly AgeBand[];
  rows: readonly { ageBand: AgeBand; girls: Count; boys: Count; total: Count }[];
  totals: { girls: Count; boys: Count; total: Count };
  hidden: { underFloor: number; secondary: number };
}

export interface PortalReceipt {
  reference: string;
  receivedAt: IsoDateTime;
  signedBy: string;
  status: "in_review";
  /** Working days the authority takes to check it. */
  checkedWithinWorkingDays: number;
  authoritySees: PortalSuppressedTable;
  /** The CSV the report came from, when it was sent with `importFileId`. */
  importedFrom?: { fileId: string; name: string };
}

/** The codes the import API answers with, in the order the guide lists them. */
export type ImportErrorCode =
  | "names_not_accepted"
  | "unknown_field"
  | "totals_mismatch"
  | "wrong_academy"
  | "key_revoked"
  /** The key's end passed (or a rotation's overlap ended): make a new one (`createApiKey`). */
  | "key_expired"
  | "already_reviewed"
  | "late"
  | "duplicate";

export interface ImportErrorExample {
  code: ImportErrorCode;
  /** The HTTP status the vendor receives. */
  http: 200 | 202 | 401 | 403 | 409 | 422;
  /** The numbers, dates and field names the sentence is made of (never a child). */
  params: Readonly<Record<string, string | number>>;
}

export interface ImportVendor {
  name: LocalizedText;
  /** What kind of software it is. */
  kind: "academy_software" | "club_management" | "academy_management";
  how: "built_in" | "import_api";
  /** Academies linked, from the register. */
  academies: number;
}

/**
 * The import API of other academy software (board PortalApi): public documentation with the
 * numbers the sample authority has today. Counts and statuses only: a named record never
 * travels on this API.
 */
export interface PortalApiGuide {
  authority: { shortName: string; name: LocalizedText };
  /** The schema a vendor writes to (`<authority>.submission/1`). */
  schema: string;
  /** How the authority's academies report: through the import API, the portal, Academorix. */
  doors: { api: number; portal: number; academorix: number; total: number };
  /** Requests a minute per key, and how long a key lasts and overlaps its successor. */
  limits: {
    perMinute: number;
    keyMonths: number;
    overlapDays: number;
    breakingChangeMonths: number;
  };
  /** The pack the figures answer, and a pack the next version brings. */
  pack: { version: string; next: { version: string; from: IsoDate } };
  /** The scheme the owner confirms the key with. */
  idScheme: LocalizedText;
  /** Counts under this show "Fewer than" and rates need this base. */
  floor: number;
  rateBase: number;
  errors: readonly ImportErrorExample[];
  /** The hard case: a vendor sends a child's name. The field path it names. */
  hardCase: { academy: AcademyRef; licenceNumber: string; field: string; keyId: string };
  /** A late report: the academy and how long it is late. */
  late: { academy: AcademyRef; figuresFrom: IsoDate; daysLate: number };
  sandbox: { academies: number };
  vendors: readonly ImportVendor[];
}

export interface PortalApi {
  /** Public: how other academy software reports to the authority. */
  getPortalApiGuide(): Promise<PortalApiGuide>;
  getPortalHome(): Promise<PortalHome>;
  getPortalReportForm(): Promise<PortalReportForm>;
  /**
   * Sends the quarterly report. Anything that looks like a name is refused whole
   * (`failed_precondition`, reason `names_not_accepted`, the field in `details`); rows that do
   * not add up to their total are `invalid_argument` (reason `totals_mismatch`). A corrected
   * report may be sent until the authority has checked the first.
   */
  submitPortalReport(input: SubmitPortalReportInput): Promise<PortalReceipt>;
  /**
   * The cases against the academy signed in to the portal (portal session; `unauthenticated`
   * without one), newest first, each with the step an appeal may be filed against; paged by cursor
   * like every other list (`total` counts all of the academy's cases).
   */
  listPortalCases(query?: PageQuery): Promise<Page<PortalCase>>;
  /**
   * The academy files its appeal through its own portal session (owner or admin; the academy comes
   * from the session, never from the request). Academy-scoped: a case of another academy is
   * `not_found`. Same rules as the official-side `fileAppeal` (the window, `late` filings wait for
   * the committee chair): `failed_precondition` `case_closed`, `appeal_exists`,
   * `step_not_appealable`; `invalid_argument` (`grounds`, `documentFileIds`). Idempotent. Answers
   * the academy's own view of the appeal.
   */
  fileAppealAsAcademy(input: FileAppealAsAcademyInput): Promise<PortalAppeal>;
  /** The academy's appeal against a case of its own. `not_found` for another academy's case or a case with no appeal. */
  getPortalAppeal(query: { caseId: string }): Promise<PortalAppeal>;
}
