import type {
  AcademyRef,
  ClockTime,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  PersonPicture,
  SportKey,
  TextRef,
} from "./common";
import type { StaffRoleKey } from "./academies";
import type { PendingApprovalAnswer } from "./approvals";
import type { OfficialRole } from "./session";

/*
 * REQUESTS domain: named record requests, level D. The one place a record about one child can
 * be read by the authority, and even there the child is a reference, never a name. A request
 * names one academy, one kind of record, the narrowest scope, a legal basis and a reason; a
 * second official approves it (nobody approves their own); the academy answers; the record is
 * then readable for a few days, read only, watermarked, and every opening is logged on both
 * sides and in the family's access log.
 *
 * Medical and safeguarding records are never shared through a request: the kinds are not in the
 * contract, and asking for one is `invalid_argument`.
 */

export type RecordKind =
  | "incident_report"
  | "session_register"
  | "staff_credential"
  | "complaint_file";

export type RequestStatus =
  | "awaiting_approval"
  | "awaiting_academy"
  | "shared"
  | "refused"
  /** The second official said no. The academy was told nothing. */
  | "declined"
  /** The reading time is over. */
  | "ended"
  | "closed";

export type RequestTab = "open" | "shared" | "refused" | "closed";

/** An adult of the academy named on a request (who shared it, who refused it). */
export interface AcademyPerson {
  name: LocalizedText;
  initials: string;
  picture?: PersonPicture;
  role: "owner" | "manager";
}

export interface RequestScope {
  kind: "record" | "date";
  /** The scope in the words the sample world gives it, or the official's own line below. */
  text?: TextRef;
  /** What the official typed to name the one record. Never a child's name. */
  recordRef?: string;
  date?: IsoDate;
}

export interface RequestRow {
  /** The request's number as the authority writes it. Also its id. */
  id: string;
  recordKind: RecordKind;
  scope: RequestScope;
  academy: AcademyRef;
  areaId: string;
  officeId: string;
  legalBasis: { id: string; label: LocalizedText };
  /** The reason as the academy reads it: the sample world's, or the official's own words. */
  reasonText?: TextRef;
  reason?: string;
  askedBy: OfficialRef;
  askedAt: IsoDateTime;
  /** The official asked to approve, and when they did. */
  approver: OfficialRef;
  approvedAt: IsoDateTime | null;
  status: RequestStatus;
  /** How many days the record may be read, counted from the first opening. */
  days: number;
  /** True when the child's identity is in the scope (needs a senior approver). */
  includeIdentity: boolean;
  download: false;
  /** For `awaiting_academy`: the day the academy must answer by. */
  answerBy?: IsoDate;
  shared?: { at: IsoDateTime; by: AcademyPerson; familyTold: boolean };
  refusal?: {
    at: IsoDateTime;
    by: AcademyPerson;
    reason: TextRef;
    /** The words the academy typed when it refused on the academy's side of the demo. */
    note?: string;
  };
  declined?: { at: IsoDateTime; by: OfficialRef; note: string };
  firstOpenedAt?: IsoDateTime;
  /** Set at the first opening: the reading time runs from there. */
  readableUntil?: IsoDateTime;
  endedAt?: IsoDateTime;
  /** A refused request closed by the authority: how, when and by whom. */
  closed?: {
    at: IsoDateTime;
    by: OfficialRef;
    how: "close" | "legal_channel";
    /** The reference of the order served outside Oversight, when one was recorded. */
    reference?: string;
  };
  /** Times the record was opened. */
  openings: number;
  /**
   * The approval that waits on this request (`approveRequest` held by a chain the authority added),
   * or `null`. While one waits, a second approve or decline is refused with `approval_pending`.
   */
  pendingApprovalId: string | null;
  /** A case the request serves, when it names one. */
  caseId?: string;
  can: { approve: boolean; decline: boolean; openView: boolean; close: boolean };
}

export interface RequestsQuery extends PageQuery {
  /** Absent: every request of the year. */
  tab?: RequestTab;
}

export interface RequestsPage extends Page<RequestRow> {
  counts: Record<RequestTab | "all", number>;
  summary: {
    thisYear: number;
    /** Requests of the year the academy shared (readable now or since ended). */
    shared: number;
    refused: number;
    open: number;
    awaitingApprover: number;
    awaitingAcademy: number;
    readableNow: readonly { id: string; until: IsoDateTime }[];
  };
  canRequest: boolean;
  canApprove: boolean;
}

export interface RequestOptions {
  /** The kinds of record the standards pack allows a request for. */
  recordKinds: readonly {
    kind: RecordKind;
    scopes: readonly RequestScope["kind"][];
    /** Whether the record is about a child (so identity can be asked for at all). */
    aboutChild: boolean;
  }[];
  /** Kinds that are never offered, as a flag for the notice: the app holds the words. */
  neverShared: { medical: true; safeguarding: true };
  /** The legal bases, in the authority's own words. */
  legalBases: readonly { id: string; label: LocalizedText }[];
  packVersion: string;
  maxDays: number;
  dayChoices: readonly number[];
  reasonLength: { min: number; max: number };
  /** Download is off in this pack for every kind. */
  downloadAllowed: false;
  /** Who may be the second approver: never the caller. `senior` may approve identity. */
  approvers: readonly { official: OfficialRef; role: OfficialRole; senior: boolean }[];
}

export interface CreateRequestInput extends Idempotent {
  academyId: string;
  recordKind: RecordKind;
  scope: { recordRef?: string; date?: IsoDate };
  legalBasisId: string;
  /** 20 to 500 characters. The academy reads it word for word. */
  reason: string;
  /** 1 to 7. */
  days: number;
  includeIdentity: boolean;
  download: false;
  approverId: string;
}

export interface RequestDecisionInput extends Idempotent {
  requestId: string;
  /** A note for the record: optional on approval, needed (20 to 500 characters) to decline. */
  reason?: string;
}

/** The child a record is about: a reference, never a name, at any scope. */
export interface AthleteReference {
  /** `ATH-•••• 7731` */
  athleteRef: string;
  /**
   * Whether identity was in the request's scope. When it was, the academy shows it to the
   * requester inside its own secure view; this contract still carries no name.
   */
  identity: { requested: false } | { requested: true; redacted: true };
}

/** An adult named on a shared record (staff on duty, who signed off). */
export interface RecordAdult {
  name: LocalizedText;
  role: StaffRoleKey;
  picture?: PersonPicture;
}

export interface SharedIncidentReport {
  kind: "incident_report";
  branch: { name: LocalizedText; areaId: string };
  /** A place inside the venue ("pitch 2"), as a catalogue sentence. */
  place: TextRef;
  occurredAt: IsoDateTime;
  session: { sport: SportKey; ageGroup: string; from: ClockTime; to: ClockTime };
  incidentKind: "injury" | "illness" | "behaviour" | "near_miss";
  reportedAs: "serious" | "minor";
  athlete: AthleteReference;
  staffOnDuty: readonly RecordAdult[];
  atTheTime: { athletes: number; adults: number; withinRatio: boolean };
  firstAid: { by: RecordAdult; validTo: IsoDate; maskedReference: string };
  familyTold: { at: ClockTime; how: "phone" | "in_person"; by: RecordAdult };
  /** What happened, in neutral words with no name. */
  whatHappened: TextRef;
  /** Medical details stay with the academy and the family. */
  medicalShared: false;
  changedAfter: TextRef | null;
  signOff: { state: "signed_off" | "open"; at?: IsoDateTime; by?: RecordAdult; inTime?: boolean };
}

export interface SharedSessionRegister {
  kind: "session_register";
  branch: { name: LocalizedText; areaId: string };
  session: { sport: SportKey; ageGroup: string; date: IsoDate; from: ClockTime; to: ClockTime };
  staffOnDuty: readonly RecordAdult[];
  athletes: readonly (AthleteReference & { present: boolean })[];
  atTheTime: { athletes: number; adults: number; withinRatio: boolean };
}

export interface SharedStaffCredential {
  kind: "staff_credential";
  staff: RecordAdult;
  credential: "background_check" | "coaching_licence" | "first_aid" | "safeguarding_training";
  appliedOn: IsoDate | null;
  issuedOn: IsoDate | null;
  validTo: IsoDate | null;
  status: "valid" | "expired" | "in_review" | "missing";
  maskedReference: string | null;
  /** The sessions the adult worked while the credential was not in date. */
  sessionsWithout: number;
}

export interface SharedComplaintFile {
  kind: "complaint_file";
  /** The complaint's number as the authority's call centre wrote it. */
  number: string;
  receivedOn: IsoDate;
  raisedBy: "family" | "staff" | "public";
  about: TextRef;
  academyAnswer: { on: IsoDate; by: RecordAdult; text: TextRef } | null;
  state: "answered" | "open";
}

export type SharedRecord =
  | SharedIncidentReport
  | SharedSessionRegister
  | SharedStaffCredential
  | SharedComplaintFile;

/** Where an opening is written. A record about an adult goes to that adult's log, not a family's. */
export type OpeningLog =
  | "authority_audit"
  | "academy_log"
  | "family_access_log"
  | "staff_member_log";

export interface RequestOpening {
  id: string;
  at: IsoDateTime;
  official: OfficialRef;
  role: OfficialRole;
  readOnly: true;
}

/** The read-only record of a shared request. Never kept by a client after the screen closes. */
export interface RequestView {
  request: RequestRow;
  record: SharedRecord;
  /** What is drawn across the record: who is reading, under which request, and when. */
  watermark: { official: LocalizedText; requestId: string; at: IsoDateTime };
  readableUntil: IsoDateTime;
  daysLeft: number;
  download: false;
  /** The places this opening was written to. */
  logged: readonly OpeningLog[];
  opening: RequestOpening;
}

export interface CloseRequestInput extends Idempotent {
  requestId: string;
  /** Nothing more is asked, or an order is served outside Oversight and its reference recorded. */
  how: "close" | "legal_channel";
  /** For `legal_channel`: the order's reference, 3 to 40 characters. */
  reference?: string;
  /** Why it is closed, for the authority's audit log only (the academy does not see it). */
  note?: string;
}

export interface RequestsApi {
  listRequests(query?: RequestsQuery): Promise<RequestsPage>;
  getRequestOptions(): Promise<RequestOptions>;
  createRequest(input: CreateRequestInput): Promise<RequestRow>;
  /**
   * The second official approves. The request becomes `awaiting_academy` (the day the academy
   * must answer by is in `answerBy`); **nothing is shared yet** and `can.openView` stays false. Only
   * the academy's own answer (`shareRequest`, `refuseRequest` of the academy side) moves it to
   * `shared` or `refused`. `failed_precondition` with reason `own_request`,
   * `senior_approver_required` (identity in scope) or `not_awaiting_approval`. Where the authority
   * governs this approval with a chain of its own the answer is a `PendingApprovalAnswer`: the
   * request stays `awaiting_approval` until the chain's last approver says yes.
   */
  approveRequest(input: RequestDecisionInput): Promise<RequestRow | PendingApprovalAnswer>;
  declineRequest(input: RequestDecisionInput): Promise<RequestRow>;
  /**
   * What happens after an academy refused: close the request (the refusal stays on the record
   * of both sides) or raise it through the legal channel. `failed_precondition`
   * `not_refused`; `invalid_argument` for a missing reference on `legal_channel`.
   */
  closeRequest(input: CloseRequestInput): Promise<RequestRow>;
  /**
   * The shared record, for the request's asker or approver, until its end. Every call is an
   * opening and is logged. Anything else is `not_found`; a request whose time is over answers
   * `failed_precondition` with reason `expired` and the end in `details`.
   *
   * @deprecated A `GET` that writes a log line: a cache, a prefetch or a retry can open the record
   * twice. Use `openRequestView`.
   */
  getRequestView(query: { requestId: string }): Promise<RequestView>;
  /**
   * Opens the shared record: the same answer as `getRequestView`, as the write it is. Opening is
   * logged, so a retry, a prefetch or a cache must never repeat it: this is a `POST`, idempotent
   * per intent (a replay of the key answers the first view and writes no second opening), and a
   * client never keeps the answer. Same errors as `getRequestView`.
   */
  openRequestView(input: { requestId: string } & Idempotent): Promise<RequestView>;
  /** The openings of a request, newest first. */
  listRequestOpenings(query: { requestId: string }): Promise<readonly RequestOpening[]>;
}
