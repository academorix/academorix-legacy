import type {
  AcademyRef,
  BandedCount,
  ClockTime,
  Count,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  PersonPicture,
  Rate,
  TextRef,
} from "./common";
import type { AcademyBranch } from "./academies";
import type { PillarScore } from "./entities";
import type { RequestRow } from "./requests";

/*
 * ACADEMY RECORD domain (boards CcAcademyLicence and CcAcademyShared): the three tabs of an
 * academy's page the register's row does not carry: Licence and documents, Facilities and what
 * the academy Shares. An academy outside the caller's reach is `not_found`. Documents open only
 * through a recorded signed link, never as bytes in an answer; every figure of the shared tab is
 * a count of adults, sessions or places, or a `Count` / `Rate` / `BandedCount` the server has
 * already suppressed. No answer names a child.
 */

export type PillarKey = PillarScore["key"];

export type DocumentKind =
  | "trade_licence"
  | "insurance_certificate"
  | "premises_approval"
  | "safeguarding_policy"
  | "fees_policy"
  | "emergency_plan";

export type DocumentStatus = "approved" | "in_review" | "replaced" | "missing";

/** An adult of the academy named on what it sent (who sent a document, who accepted the link). */
export interface RecordPerson {
  name: LocalizedText;
  picture?: PersonPicture;
}

export interface AcademyDocument {
  id: string;
  kind: DocumentKind;
  /** The version of a policy ("Safeguarding policy, version 4"). */
  version?: number;
  /** The pillar the document counts for. */
  pillar: PillarKey;
  /** The branch it is for, or `null` for every branch. */
  branchId: string | null;
  status: DocumentStatus;
  validTo?: IsoDate;
  /** The day a replaced document ended. */
  endedOn?: IsoDate;
  /** A policy's next review; an emergency plan's next drill. */
  reviewBy?: IsoDate;
  /** Whole days left, only when under 30. */
  expiresInDays?: number;
  sentOn?: IsoDate;
  sentBy?: RecordPerson;
  /** Who issued it, in the authority's own words (the premises approval's authority). */
  issuedBy?: LocalizedText;
  /** A line under the title (`oversight.documentNote.<key>`). */
  note?: TextRef;
  /** False for a document that was never sent. */
  canOpen: boolean;
}

export interface AcademyDocumentsQuery {
  academyId: string;
  /** Documents that count for one pillar. */
  pillar?: PillarKey;
  /** `current` leaves out replaced versions; `all` (default) keeps them. */
  show?: "current" | "all";
}

export interface AcademyDocuments {
  academy: AcademyRef;
  items: readonly AcademyDocument[];
  /** Of every document of the academy, whatever the filter. */
  counts: { current: number; replaced: number };
  /** The pillars the academy's documents count for, for the filter. */
  pillars: readonly PillarKey[];
  /** How long a signed link works. */
  linkSeconds: number;
}

export interface DocumentOpening {
  documentId: string;
  at: IsoDateTime;
  lastsSeconds: number;
  by: OfficialRef;
  /**
   * The stored file behind the opening, readable by the opener only: `createDownload({ fileId })`
   * answers the signed link (5 minutes, a new one per press, never cached).
   */
  fileId?: string;
}

export interface RegistryCheck {
  checkedOn: IsoDate;
  /** The number, holder and dates match the licence registry. */
  matches: boolean;
}

/** A place the academy trains at: what is there (`oversight.facility.<key>`). */
export type FacilityKey =
  | "pitches"
  | "courts"
  | "dojo"
  | "hall"
  | "pool"
  | "learner_pool"
  | "track"
  | "changing_rooms";

export interface FacilityBranch extends AcademyBranch {
  facilities: readonly { key: FacilityKey; count: number; sport?: string }[];
  /** Pool or apparatus checks, for the sports that need them. */
  checks?: { kind: "pool" | "apparatus"; status: "met" | "not_met" | "not_seen"; note: TextRef };
  /** For a branch whose premises approval is in review: who sent it and who has it. */
  approval?: { sentOn: IsoDate; by: RecordPerson; reviewer: OfficialRef };
}

export interface AcademyFacilities {
  academy: AcademyRef;
  branches: readonly FacilityBranch[];
  summary: { approved: number; inReview: number; missing: number };
}

/** One shared figure; the kind says which parts it has. */
export type SharedFigureValue =
  | { kind: "of"; n: number; of: number; unit: "staff" }
  | { kind: "number"; n: number }
  | { kind: "rate"; rate: Rate; sessions: number }
  | { kind: "athletes"; total: Count; cells: number; hidden: number }
  | { kind: "incidents"; injury: BandedCount; illness: BandedCount; other: BandedCount }
  | { kind: "safety"; value: BandedCount }
  | { kind: "live"; sessions: number; athletes: Count };

export type SharedFigureKey =
  | "staff_verified"
  | "credentials_expiring"
  | "training_coverage"
  | "sessions_within_ratio"
  | "athletes_by_cell"
  | "incidents_by_kind"
  | "concerns_raised"
  | "sessions_now";

export interface SharedFigure {
  key: SharedFigureKey;
  value: SharedFigureValue;
  /** When it was last sent. */
  sentAt: IsoDateTime;
  every: "night" | "five_minutes";
}

export interface SharedOpening {
  id: string;
  by: OfficialRef;
  /** The official's role, as the catalogue words it (`oversight.role.<role>`). */
  role: string;
  at: IsoDateTime;
  /** What was opened (`oversight.openingWhat.<key>`). */
  what: TextRef;
  /** The branch a premises approval is of. */
  branch?: LocalizedText;
  reason: TextRef;
  /** The request it was opened under, when it was. */
  requestId?: string;
}

export type SharedLink =
  | {
      state: "linked";
      acceptedBy: RecordPerson;
      acceptedOn: IsoDate;
      /** The authority's own wording of the legal basis (its licence condition and its standard). */
      legalBasis: LocalizedText;
      since: IsoDate;
      figuresAt: ClockTime;
      liveEveryMinutes: number;
    }
  | {
      state: "waiting";
      invitedOn: IsoDate;
      remindedOn?: IsoDate;
    };

export interface AcademyShared {
  academy: AcademyRef;
  link: SharedLink;
  /** `null` for a role without the requests section. */
  requests: { total: number; items: readonly RequestRow[] } | null;
  automatic: { total: number; rows: readonly SharedFigure[]; workedOutAt: IsoDateTime };
  openings: { total: number; since: IsoDate; latest: readonly SharedOpening[] };
  documents: {
    total: number;
    latest: readonly Pick<
      AcademyDocument,
      "id" | "kind" | "version" | "sentOn" | "sentBy" | "status"
    >[];
  };
  can: { remind: boolean };
}

export interface AcademyRecordApi {
  /** An academy's documents. Outside reach: `not_found`. */
  getAcademyDocuments(query: AcademyDocumentsQuery): Promise<AcademyDocuments>;
  /**
   * Opens one document through a signed link that works for `linkSeconds`. The opening is kept
   * in the academy's log and the authority's. `failed_precondition` `not_sent` for a document the
   * academy never sent.
   */
  openAcademyDocument(
    input: { academyId: string; documentId: string } & Idempotent,
  ): Promise<DocumentOpening>;
  /** Asks the licence registry again whether number, holder and dates match. */
  checkLicenceRegistry(input: { academyId: string } & Idempotent): Promise<RegistryCheck>;
  getAcademyFacilities(query: { academyId: string }): Promise<AcademyFacilities>;
  getAcademyShared(query: { academyId: string }): Promise<AcademyShared>;
  /** Sends the invitation again to an academy that has not accepted the link. */
  remindAcademyLink(input: { academyId: string } & Idempotent): Promise<{ remindedOn: IsoDate }>;
}
