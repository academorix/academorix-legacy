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
  PersonPicture,
  SportKey,
  TextRef,
} from "./common";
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
   * reads its header: a column that could hold a person refuses the report whole
   * (`failed_precondition`, reason `names_not_accepted`, field `importFileId`). The receipt names
   * the file.
   */
  importFileId?: string;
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
}
