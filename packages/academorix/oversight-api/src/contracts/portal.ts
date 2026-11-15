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
}

export interface PortalApi {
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
