import type {
  AcademyRef,
  Band,
  ClockTime,
  FindingSeverity,
  Idempotent,
  Revisioned,
  InspectionKind,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LocalizedText,
  OfficialRef,
  PersonPicture,
  SportKey,
  TextRef,
} from "./common";
import type { RequestScope } from "./requests";
import type { OfficialRole } from "./session";

/*
 * ACADEMY SIDE domain (design canvas, boards AcRequirements, AcWhatWeShare, AcInspectionVisit,
 * AcFinding, AcRequest, AcBadge and AcLinkAccept).
 *
 * In the real product these pages live in the academy's own console (launch code, which Oversight
 * never touches). The demo builds them as sample pages signed in as a sample academy owner, so a
 * whole flow can be walked: an academy answers a finding, shares or refuses a record, accepts a
 * link, and what the officials' screens show changes with it.
 *
 * The academy is an adult organisation: its staff are named, its athletes are a `Count` the
 * server cuts before they leave, and a child is only ever a reference (`ATH-•••• 2291`) inside
 * a record the academy chose to share. The session names the academy and the person: no request
 * carries an academy id, a role or a permission.
 *
 * A sentence the server chooses is an `AcademyLine`: a key of the app's catalogue
 * (`oversight.academySide.line.<key>`), numbers and dates as `params`, and adults' names as
 * `names` (each in its languages). The server never sends wording.
 */

export interface AcademyLine {
  key: string;
  params?: Readonly<Record<string, string | number>>;
  names?: Readonly<Record<string, LocalizedText>>;
}

export interface AcademyPersonRef {
  name: LocalizedText;
  initials: string;
  picture?: PersonPicture;
}

export type AcademyViewerRole = "owner" | "admin";

export type AcademySidePage =
  | "requirements"
  | "share"
  | "visits"
  | "findings"
  | "requests"
  | "badge"
  | "links";

export interface ActivityItem {
  id: string;
  line: AcademyLine;
  on: IsoDate;
  time?: ClockTime;
  target: { page: AcademySidePage; id?: string };
}

export interface AcademySideSession {
  academy: AcademyRef & {
    branches: readonly { id: string; name: LocalizedText }[];
    sports: readonly SportKey[];
  };
  viewer: AcademyPersonRef & {
    role: AcademyViewerRole;
    /** An admin has no money permission: payment requirements are not theirs. */
    canManageMoney: boolean;
  };
  authority: { shortName: string; name: LocalizedText; phone: string };
  /** Open items by page, for the page's tab. */
  counts: Record<AcademySidePage, number>;
  activity: { needsYou: readonly ActivityItem[]; updates: readonly ActivityItem[] };
}

/* --------------------------------------------------------------------------- requirements */

export type RequirementGroupKey = "authority" | "federation" | "payments" | "safety" | "law";
export type RequirementState = "needs_you" | "in_review" | "approved" | "coming";

export type RequirementDue =
  | { kind: "now" }
  | { kind: "none" }
  | { kind: "done" }
  | { kind: "each_night" }
  | { kind: "date"; date: IsoDate }
  | { kind: "from"; date: IsoDate };

export interface AcademyRequirementRow {
  id: string;
  title: AcademyLine;
  detail?: AcademyLine;
  /** The pillar of the authority's pack, or what the requirement is (a document, a figure). */
  pillar: string | null;
  source: "system_figure" | "document" | "declaration" | "registration";
  due: RequirementDue;
  state: RequirementState;
  /** The line under the state: "About 2 working days", "Expires in 20 days". */
  stateNote?: AcademyLine;
  action: "add" | "renew" | "see_sent" | "view" | "what_changes" | "none";
}

export interface RequirementGroup {
  key: RequirementGroupKey;
  /** The body's own name; `null` where the app has the word (payments, safety). */
  title: LocalizedText | null;
  /** The pack, its size and where its standards stand, for the authority's group. */
  summary?: AcademyLine;
  total: number;
  approved: number;
  needsYou: number;
  inReview: number;
  rows: readonly AcademyRequirementRow[];
  /** Approved ones not listed: the group's "Show 9". */
  hiddenApproved: number;
}

export interface AcademySideRequirements {
  counts: { all: number; needsYou: number; inReview: number; approved: number; coming: number };
  groups: readonly RequirementGroup[];
}

export interface RequirementReuse {
  /** The copy sent to a payment provider that would be sent again. */
  from: "payments";
  fileName: string;
  pages: number;
  sentOn: IsoDate;
  sentBy: AcademyPersonRef;
  approvedOn: IsoDate;
  /** Cover in minor units of the profile's currency. */
  coverMinor: number;
  currency: string;
  validFrom: IsoDate;
  validTo: IsoDate;
  activities: readonly SportKey[];
  branches: readonly LocalizedText[];
  /** What the authority checks, each met or not. */
  checks: readonly { key: "insurer" | "no_gap" | "every_sport" | "every_branch"; met: boolean }[];
}

export interface RequirementDetail {
  id: string;
  title: AcademyLine;
  askedBy: LocalizedText;
  mode: "send" | "coming" | "in_review" | "approved";
  /** The date the current copy ends, for a document that renews. */
  currentEnds?: IsoDate;
  /** The copy that could be reused. `null` when none exists or the viewer may not use it. */
  reuse: RequirementReuse | null;
  /** The viewer may not reuse it: why (the admin has no money permission) and who can. */
  reuseBlocked?: { by: readonly AcademyPersonRef[] };
  coming?: {
    from: IsoDate;
    todayEvery: number;
    fromEvery: number;
    graceDays: number;
    graceTo: IsoDate;
    staffToRenew: { count: number; of: number; by: IsoDate };
    publishedOn: IsoDate;
    version: string;
  };
  sent?: { at: IsoDateTime; fileName: string; reused: boolean; fileId?: string };
  /** Usual answer time, in working days. */
  answerWithinDays: number;
}

export interface SendRequirementInput extends Idempotent {
  requirementId: string;
  source: "reuse" | "upload";
  /**
   * The name of a file chosen on the device, for `upload`. Deprecated: send `fileId` (the screens
   * move to it), and the name is the file's own.
   */
  fileName?: string;
  /** The uploaded document (purpose `evidence_document`, `clean`), for `upload`. */
  fileId?: string;
}

/* ---------------------------------------------------------------------------------- links */

export type LinkKind = "authority" | "federation";
export type LinkState = "linked" | "waiting" | "stopped" | "declined";
export type DataLevel = "A" | "B" | "C" | "D";

export interface AuthorityLink {
  id: string;
  kind: LinkKind;
  name: LocalizedText;
  state: LinkState;
  /** Linked since. */
  since?: IsoDate;
  invitedOn?: IsoDate;
  reminderOn?: IsoDate;
  askedBy?: { name: LocalizedText; title: LocalizedText | null };
  acceptedBy?: { person: AcademyPersonRef; on: IsoDate };
  /** The legal basis in the authority's words, or `null` where the academy chose the link. */
  basis: LocalizedText | null;
  /** The licence requires the link: it cannot be stopped here. */
  required: boolean;
  /** Only some of the academy's programmes cross, for a federation. */
  scope: { sports: readonly SportKey[] | "all"; branches: readonly LocalizedText[] };
  crosses: readonly DataLevel[];
  /** Figures and what would cross, as counts of sets (never a child). */
  wouldShare: { figures: number };
  /** The line an authority gives an academy for a question about the link. */
  contact: { phone: string | null; office: LocalizedText | null };
  can: { accept: boolean; decline: boolean; stop: boolean };
}

export interface AuthorityLinks {
  links: readonly AuthorityLink[];
  /** Links waiting for the owner, for the tab's count. */
  waiting: number;
  /** What accepting needs: the owner confirms it is them. */
  confirm: { method: "passkey"; person: AcademyPersonRef; role: AcademyViewerRole };
}

export interface LinkAnswerInput extends Idempotent {
  linkId: string;
}

/* ------------------------------------------------------------------------------- what we share */

export interface ShareFigure {
  key: string;
  value: AcademyLine;
  sentAt: ClockTime;
  /** A count of children here is already cut to the floor before it leaves. */
  children: boolean;
}

export interface ShareDocument {
  id: string;
  title: AcademyLine;
  on: IsoDate;
  by: AcademyPersonRef;
  state: "in_review" | "approved" | "expiring";
  expiresInDays?: number;
}

export interface ShareRequestRow {
  id: string;
  line: AcademyLine;
  state: "shared" | "closed" | "waiting" | "refused" | "withdrawn";
  sharedBy?: AcademyPersonRef;
  sharedAt?: IsoDateTime;
  readableUntil?: IsoDate;
  familyTold: boolean;
  askedBy: OfficialRef;
  approvedBy: OfficialRef | null;
  endedOn?: IsoDate;
  can: { withdraw: boolean };
}

export interface ShareOpening {
  id: string;
  official: OfficialRef & { role: OfficialRole; office: LocalizedText | null };
  at: IsoDateTime;
  what: AcademyLine;
  reason: AcademyLine;
}

export interface WhatWeShare {
  link: AuthorityLink;
  figures: { total: number; shown: readonly ShareFigure[] };
  documents: { total: number; shown: readonly ShareDocument[] };
  requests: readonly ShareRequestRow[];
  openings: { total: number; sinceLinked: IsoDate | null; shown: readonly ShareOpening[] };
  /** Software that reports for the academy, with its key's last four characters. */
  software: readonly { id: string; name: LocalizedText; keyEnding: string; since: IsoDate }[];
}

export interface StopSharingInput extends Idempotent {
  linkId: string;
}

/* ---------------------------------------------------------------------------------- visits */

export type VisitTaskState = "open" | "done";

export interface AcademyVisitTask {
  id: string;
  /** A task the demo's person wrote, or the sample world's: its words. */
  line: AcademyLine | null;
  text?: string;
  detail?: AcademyLine;
  assignee: AcademyPersonRef;
  state: VisitTaskState;
}

export interface AcademyVisit {
  /** Changes on every write to the visit (confirmed, a move asked, a task added or ticked). Send it back with `setVisitTask`. */
  revision: string;
  id: string;
  number: string;
  kind: InspectionKind;
  /** `planned`: before the day. `today`: the inspector is here. `closure`: asked on a closure day. */
  phase: "planned" | "today" | "arrived";
  branch: { id: string; name: LocalizedText; areaId: string };
  date: IsoDate;
  from: ClockTime;
  to: ClockTime;
  /** When the academy was told, and how many working days before. */
  told: { on: IsoDate; workingDaysBefore: number; withChecklist: boolean } | null;
  inspector: OfficialRef & { office: LocalizedText | null };
  /** Whether the academy confirmed the visit, and when. */
  confirmedOn: IsoDate | null;
  moveAsked: { on: IsoDate; date: IsoDate | null } | null;
  /** Who meets the inspector. */
  meets: readonly AcademyPersonRef[];
  checklist: {
    items: number;
    fromRecords: number;
    toShow: number;
    sections: readonly {
      key: string;
      onFile: number;
      of: number;
      /** A number of the section's items that need the academy. */
      needsYou: number;
    }[];
  };
  tasks: readonly AcademyVisitTask[];
  /** On the day: the checklist items the inspector is working through. */
  onSite: {
    arrivedAt: ClockTime | null;
    withInspector: { person: AcademyPersonRef; checkedInAt: ClockTime | null } | null;
    coming: { person: AcademyPersonRef; eta: ClockTime } | null;
    items: readonly { key: string; section: string; state: "seen" | "next" }[];
    itemsToShow: number;
  } | null;
  /** A closure day the academy marked that the visit falls on, and days both are free. */
  closure: { reason: "works"; to: IsoDate; freeDays: readonly IsoDate[] } | null;
  /** The number to check the visit is real, and when the authority answers it. */
  verify: {
    phone: string | null;
    hours: { fromWeekday: number; toWeekday: number; from: ClockTime; to: ClockTime } | null;
  };
  can: { confirm: boolean; askToMove: boolean; addTask: boolean };
}

export interface AcademyVisits {
  visits: readonly AcademyVisit[];
  /** Persons of the academy a task may be given to. */
  team: readonly AcademyPersonRef[];
}

export interface ConfirmVisitInput extends Idempotent {
  visitId: string;
}
export interface AskToMoveVisitInput extends Idempotent {
  visitId: string;
  /** A day chosen from the days both are free, or none. */
  date: IsoDate | null;
}
export interface AddVisitTaskInput extends Idempotent {
  visitId: string;
  text: string;
  /** Index into `AcademyVisits.team`. */
  assigneeIndex: number;
}
export interface SetVisitTaskInput extends Idempotent, Revisioned {
  visitId: string;
  taskId: string;
  done: boolean;
}

/* ------------------------------------------------------------------------------- findings */

export type AcademyFindingState = "needs_reply" | "overdue" | "reply_sent" | "closed";

export interface AcademyFindingRow {
  id: string;
  number: string;
  severity: FindingSeverity;
  /** A key of the corrective titles, or `item.<checklist item>`. */
  title: string;
  standard: string;
  state: AcademyFindingState;
  replyBy: IsoDate;
  daysLeft: number;
  overdueDays?: number;
  raisedOn: IsoDate;
  inspector: OfficialRef & { office: LocalizedText | null };
  photos: number;
}

export interface AcademyFinding extends AcademyFindingRow {
  branch: LocalizedText | null;
  /** What the inspector saw, in the inspector's words (a place, never a person). */
  saw: {
    text: string | null;
    line: AcademyLine | null;
    photo: { by: OfficialRef; at: IsoDateTime } | null;
  };
  replyWithinDays: number;
  reply: {
    sentOn: IsoDate;
    time: ClockTime | null;
    /** What the academy wrote in the demo. `null` for a reply of the sample world. */
    text: string | null;
    /** A reply of the sample world, as a key of the corrective actions' words. */
    line: TextRef | null;
    files: readonly { name: string; kind: "photo" | "document"; fileId?: string }[];
  } | null;
  draft: { text: string; savedAt: ClockTime } | null;
  maxLength: number;
  can: { reply: boolean };
}

export interface AcademyFindings {
  findings: readonly AcademyFindingRow[];
  /** The last report: what was met, not met and not seen. */
  lastReport: {
    inspectionId: string;
    number: string;
    kind: InspectionKind;
    branch: LocalizedText;
    date: IsoDate;
    inspector: OfficialRef & { office: LocalizedText | null };
    receivedOn: IsoDate;
    items: number;
    met: number;
    notMet: number;
    notSeen: number;
    newFindings: number;
    signature: "signed" | "declined" | null;
  } | null;
}

export interface CheckFindingPhotoInput extends Idempotent {
  findingId: string;
  /** Deprecated: send `fileId` (an upload of purpose `visit_photo`); the name check stays for old callers. */
  fileName?: string;
  fileId?: string;
}
export interface FindingPhotoCheck {
  /** The file that was checked, when it was an upload. */
  fileId?: string;
  accepted: boolean;
  /** `person_in_photo`: a photo with a person in it is never added. */
  reason?: "person_in_photo";
}
export interface ReplyToFindingInput extends Idempotent {
  findingId: string;
  /** 1 to `maxLength` characters. */
  text: string;
  /**
   * `fileId` is an uploaded file (a photo is purpose `visit_photo`, a document `evidence_document`,
   * each `clean`); its name becomes `name`. A file with no `fileId` is a name only (deprecated).
   */
  files: readonly { name: string; kind: "photo" | "document"; fileId?: string }[];
}

/* ------------------------------------------------------------------------------- requests */

export type AcademyRequestState =
  | "waiting"
  | "shared"
  | "refused"
  | "question"
  | "withdrawn"
  | "ended";

export interface RequestPreviewRow {
  /** `ATH-•••• 2291`: a reference, never a name. */
  athleteRef: string;
  attendance: "present";
}

export interface AcademyRequestRecord {
  id: string;
  /** What it is: the record the request names. */
  title: AcademyLine;
  asked: boolean;
  /** Why it cannot be chosen when it was not asked for. */
  notAsked?: AcademyLine;
  preview?: {
    title: AcademyLine;
    present: number;
    adults: readonly AcademyPersonRef[];
    rows: readonly RequestPreviewRow[];
    more: number;
  };
}

export interface AcademyRequestRow {
  id: string;
  recordKind: "incident_report" | "session_register" | "staff_credential" | "complaint_file";
  state: AcademyRequestState;
  receivedAt: IsoDateTime;
  answerBy: IsoDate | null;
  askedBy: OfficialRef & { role: OfficialRole; office: LocalizedText | null };
  approvedBy: (OfficialRef & { role: OfficialRole }) | null;
  approvedAt: IsoDateTime | null;
  /** The scope and the reason as the officials' requests carry them. */
  scope: RequestScope;
  reasonText?: TextRef;
  reason?: string;
}

export interface AcademyRequest extends AcademyRequestRow {
  /** The legal basis in the authority's words. */
  basis: LocalizedText;
  readDays: number;
  /** Identity of children is never part of what a request here asks for. */
  identityAsked: boolean;
  families: number;
  records: readonly AcademyRequestRecord[];
  /** The record the preview shows: the one asked for. */
  askedRecordId: string;
  question: { text: string; at: IsoDateTime } | null;
  /** The words the academy typed in the demo, or the sample world's reason as a key. */
  refusal: { text: string | null; reasonKey: string | null; at: IsoDateTime } | null;
  shared: {
    at: IsoDateTime;
    by: AcademyPersonRef;
    readableUntil: IsoDate | null;
    opened: boolean;
  } | null;
  reasonLength: { min: number; max: number };
  can: { share: boolean; ask: boolean; refuse: boolean; withdraw: boolean };
}

export interface AcademyRequests {
  requests: readonly AcademyRequestRow[];
  waiting: number;
}

export interface ShareRequestInput extends Idempotent {
  requestId: string;
  /** The records of the request to share. Only what the request names can be chosen. */
  recordIds: readonly string[];
}
export interface RefuseRequestInput extends Idempotent {
  requestId: string;
  /** 20 to 500 characters. The authority reads it. */
  reason: string;
}
export interface AskRequestQuestionInput extends Idempotent {
  requestId: string;
  question: string;
}
export interface WithdrawRequestShareInput extends Idempotent {
  requestId: string;
}

/* ---------------------------------------------------------------------------------- badge */

export type BadgePlace = "footer" | "hero" | "about";
export type BadgeCase =
  | "shown_meets"
  | "shown_improving"
  | "provisional"
  | "below"
  | "paused"
  | "lapsed";

export interface BadgeView {
  /** Changes on every save of the badge. Send it back with `saveAcademyBadge`. */
  revision: string;
  /** The word the badge shows now: the band, never the score. Absent while it is not shown. */
  band: Band;
  licence: LicenceStatus;
  /** Whether the badge shows on the academy's site now, by the register. */
  showing: boolean;
  whyNot: "provisional" | "below" | "paused" | "lapsed" | null;
  settings: { show: boolean; places: readonly BadgePlace[] };
  /** Where the badge links to: the authority's register page of this academy. */
  linksTo: string;
  authority: { shortName: string; name: LocalizedText };
  site: { host: string; savedBy: AcademyPersonRef; savedAt: ClockTime };
  /** After the badge came off: why, and when. */
  cameOff: { on: IsoDate; was: Band; now: Band; reason: "gate_failed" } | null;
  rows: readonly {
    case: BadgeCase;
    licence: "licensed" | "provisional" | "paused" | "lapsed";
    band: Band | null;
    shown: boolean;
  }[];
}

export interface SaveBadgeInput extends Idempotent, Revisioned {
  show: boolean;
  places: readonly BadgePlace[];
}

/* ---------------------------------------------------------------------------------- the calls */

export interface AcademySideApi {
  getAcademySide(): Promise<AcademySideSession>;

  getAcademyRequirements(): Promise<AcademySideRequirements>;
  getAcademyRequirement(input: { requirementId: string }): Promise<RequirementDetail>;
  /**
   * Sends a document for a requirement: a copy reused from another provider (needs the money
   * permission: `permission_denied` for an admin) or a file chosen on the device. The requirement
   * moves to `in_review`; the authority's evidence queue is not changed in the demo.
   */
  sendAcademyRequirement(input: SendRequirementInput): Promise<RequirementDetail>;

  getAuthorityLinks(): Promise<AuthorityLinks>;
  /** Only the owner accepts, after confirming it is them. `failed_precondition` `already_answered`. */
  acceptAuthorityLink(input: LinkAnswerInput): Promise<AuthorityLinks>;
  declineAuthorityLink(input: LinkAnswerInput): Promise<AuthorityLinks>;

  getWhatWeShare(input?: { linkId?: string }): Promise<WhatWeShare>;
  /** A link the licence requires cannot be stopped (`failed_precondition` `link_required`). */
  stopSharing(input: StopSharingInput): Promise<AuthorityLinks>;

  getAcademyVisits(): Promise<AcademyVisits>;
  confirmVisit(input: ConfirmVisitInput): Promise<AcademyVisits>;
  askToMoveVisit(input: AskToMoveVisitInput): Promise<AcademyVisits>;
  addVisitTask(input: AddVisitTaskInput): Promise<AcademyVisits>;
  setVisitTask(input: SetVisitTaskInput): Promise<AcademyVisits>;

  getAcademyFindings(): Promise<AcademyFindings>;
  getAcademyFinding(input: { findingId: string }): Promise<AcademyFinding>;
  /** A photo with a person in it is never added: `accepted: false`, reason `person_in_photo`. */
  checkFindingPhoto(input: CheckFindingPhotoInput): Promise<FindingPhotoCheck>;
  /**
   * Sends the academy's reply. The officials' corrective action moves to `replied` with the
   * words and the files' kinds. `failed_precondition` `already_replied`.
   */
  replyToFinding(input: ReplyToFindingInput): Promise<AcademyFinding>;

  getAcademyRequests(): Promise<AcademyRequests>;
  getAcademyRequest(input: { requestId: string }): Promise<AcademyRequest>;
  /** Shares the record asked for: the request becomes `shared` for the officials. */
  shareRequest(input: ShareRequestInput): Promise<AcademyRequest>;
  /** `invalid_argument` (field `reason`) under 20 or over 500 characters. */
  refuseRequest(input: RefuseRequestInput): Promise<AcademyRequest>;
  askRequestQuestion(input: AskRequestQuestionInput): Promise<AcademyRequest>;
  withdrawRequestShare(input: WithdrawRequestShareInput): Promise<AcademyRequest>;

  getAcademyBadge(): Promise<BadgeView>;
  saveAcademyBadge(input: SaveBadgeInput): Promise<BadgeView>;
}

/** Every `AcademyLine` key the server may send, grouped by where it appears. */
export const ACADEMY_SIDE_LINES = {
  requirement: [
    "first_aid_every_coach",
    "premises_each_branch",
    "insurance_certificate",
    "staff_credentials",
    "safeguarding_training_yearly",
    "federation_pack",
    "payments_insurance",
    "payments_card",
    "safety_checks",
    "sender_name",
    "privacy_notice",
    "generic_standard",
  ],
  detail: [
    "valid_of_expired",
    "sent_by_on",
    "public_liability_approved",
    "figures_each_night",
    "every_year_instead",
    "cover_dates",
    "signed_by_on",
    "sender_shown_as",
    "standard_detail",
  ],
  note: ["costs_points", "about_days", "expires_in_days", "last_sent", "after_grace", "from_date"],
  activity: [
    "visit_planned",
    "first_aid_expired",
    "insurance_ending",
    "pack_published",
    "request_opened",
    "request_waiting",
    "finding_to_answer",
    "link_asked",
    "inspector_arrived",
  ],
  share: [
    "staff_verified",
    "credentials_expiring",
    "training_coverage",
    "sessions_within_ratio",
    "athletes_cells",
    "incidents_by_kind",
    "concerns_banded",
    "sessions_now",
    "doc_premises",
    "doc_policy",
    "doc_insurance",
    "request_incident",
    "request_register",
    "opening_request_view",
    "opening_document",
    "opening_sample",
    "opening_review",
    "reason_named_request",
    "reason_inspection_prep",
    "reason_sample_check",
    "reason_evidence_review",
  ],
  request: [
    "scope_session_register",
    "scope_incident",
    "scope_credential",
    "scope_complaint",
    "reason_ratio_check",
    "record_register",
    "record_register_other",
    "record_incident",
    "record_credential",
    "record_complaint",
    "record_coach_notes",
    "record_incidents",
    "not_asked_other_date",
    "not_asked_not_register",
    "not_asked_none_that_day",
    "preview_register",
  ],
  visit: ["none"],
  finding: ["none"],
} as const;

export type AcademySideLineKey =
  (typeof ACADEMY_SIDE_LINES)[keyof typeof ACADEMY_SIDE_LINES][number];
