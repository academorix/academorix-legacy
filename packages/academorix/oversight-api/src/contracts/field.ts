import type {
  AcademyRef,
  Band,
  ClockTime,
  FindingSeverity,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LocalizedText,
  OfficialRef,
  PersonPicture,
  TextRef,
} from "./common";
import type { ScanState } from "./files";
import type { InspectionRow } from "./inspections";
import type { ChecklistPackRef, PlaceKind } from "./checklist-packs";
import type { Representative } from "./handshake";
import type { AssuranceLevel, StampPlaceState } from "./presence";
import type { VisitKind } from "./visit-kinds";
import type { VisitModeState } from "./visit-mode";

/*
 * INSPECTIONS domain, in the field: an inspector's day as a route, the visit's checklist on the
 * tablet, recording a finding, closing the visit, and the corrective actions that follow.
 *
 * - A stop is a branch an academy published: a place, never a home.
 * - The checklist holds facilities, documents and staff statuses. Nothing about a child is on it
 *   and none of its fields can hold one: a count on site is a `TextRef` value the server already
 *   suppressed, a photo is a file of a place (`VisitPhoto`).
 * - Answering, recording a finding and closing need `can.conductInspections` and the caller to
 *   be the visit's own inspector (`permission_denied` otherwise). A visit outside reach is
 *   `not_found`.
 * - The device's state is the client's, not the server's: the inspector app keeps its own outbox
 *   (drafts and writes in order, each with its idempotency key) and sends it when it is back
 *   online. What the server answers is what has arrived; nothing here says what waits on a phone.
 *   Nothing of a visit reaches the academy's record, the calendar or the corrective actions
 *   until its writes have arrived.
 */

export type ChecklistAnswer = "met" | "not_met" | "not_seen" | "not_applicable";

export type ChecklistSectionKey =
  | "open_findings"
  | "licensing"
  | "people"
  | "safeguarding"
  | "health_safety"
  | "facilities";

/** Travel to a stop. Minutes come from the server's travel-time source, never from the app. */
export interface RouteLeg {
  minutes: number;
  /** `office`: the inspector sets out from, or passes by, their office. */
  via: "direct" | "office";
  officeId?: string;
  from?: ClockTime;
  to?: ClockTime;
}

/**
 * Where a planned stop stands for the inspector, in one word (the route screen says it and what the inspector may do):
 * `not_today` (planned for another day: opens on the day), `locked` (the presence lock is on and the place is not
 * confirmed yet), `ready` (the start is allowed), `started` (on site), `paused`, `closed` (nothing is edited any more; a
 * correction is an amendment with a reason) and `reassigned` (taken from this inspector: read only for them).
 */
export const ROUTE_STOP_STATES = [
  "not_today",
  "locked",
  "ready",
  "started",
  "paused",
  "closed",
  "reassigned",
] as const;
export type RouteStopState = (typeof ROUTE_STOP_STATES)[number];

export interface RouteStopLock {
  state: RouteStopState;
  /** The authority's presence lock (`VisitRules.presenceLock`) at the time of the read. */
  presenceLock: "on" | "off";
  /** Amendments made after the close (reason and author are on the visit; here only how many and the last). */
  amended?: { count: number; lastAt: IsoDateTime };
}

export interface RouteStop {
  /** 1 for the first stop of the inspector's day. */
  order: number;
  inspection: InspectionRow;
  startedAt?: ClockTime;
  endedAt?: ClockTime;
  checklist: { items: number; fromRecords: number };
  /** The academy sent an address and no map pin: the stop is drawn at its area's centre. */
  placeApproximate: boolean;
  /** The visit was moved at the academy's request. */
  moved?: { from: ClockTime; agreedOn: IsoDate };
  legBefore?: RouteLeg;
  /** The caller may open the visit's checklist. */
  canOpenChecklist: boolean;
  /** The visit was taken from this inspector (cannot make it, a conflict, the office): "Reassigned at 10:42". */
  reassignedAt?: IsoDateTime;
  /** Where the stop stands: locked until the place is confirmed, started, reassigned, closed or amended. */
  lock?: RouteStopLock;
}

export interface InspectorRoute {
  inspector: OfficialRef;
  officeIds: readonly string[];
  stops: readonly RouteStop[];
  /** When the day's route was last sent to the inspector's phone. */
  sentToPhoneAt?: IsoDateTime;
  canSendToPhone: boolean;
}

export interface RouteQuery {
  date: IsoDate;
  /** An office id or an area id inside reach. */
  scope?: string;
  inspectorId?: string;
}

export interface RouteView {
  date: IsoDate;
  today: IsoDate;
  /** Inspectors with a visit that day, in the order of their first visit. */
  routes: readonly InspectorRoute[];
  visits: number;
  /** When the travel times were worked out; `null` for a day that is not today. */
  travelAsOf: ClockTime | null;
}

/** An open finding the visit re-checks, with what the academy replied. */
export interface RecheckFinding {
  severity: FindingSeverity;
  raisedOn: IsoDate;
  replyBy: IsoDate;
  reply?: { on: IsoDate; text: TextRef };
  correctiveActionId: string;
}

/**
 * One photo kept on an item or a finding. `fileId` is the uploaded file (open it with `createDownload`)
 * and is absent for a name a device recorded with no file. `state` is the scan of that file: a photo
 * is kept only once `clean`, so it reads `pending` or `rejected` only when the server scans it again
 * later (a file found unsafe after the visit is shown as removed); a name with no file is `clean`.
 */
export interface VisitPhoto {
  name: string;
  fileId?: string;
  state: ScanState;
}

export interface ChecklistItem {
  id: string;
  /** The item's words: a key under the app's `oversight.field.item.` messages. */
  textKey: string;
  source: "on_file" | "on_site";
  /** Answered from records before the visit: the inspector confirms it on site. */
  fromRecords: boolean;
  /** What the answer rests on ("Seen on site", "On file"). */
  evidence?: TextRef;
  /** What the academy is asked for after this answer. */
  ask?: TextRef;
  answer: ChecklistAnswer | null;
  /** The inspector's own note. Never a child's name: the app says so beside the field. */
  note?: string;
  /**
   * The photos of facilities on this item, one object each: never a picture of a person. A write
   * sends them back by `photoFileIds` (the ones with a file) and `photos` (a name with none), so
   * nothing depends on their order.
   */
  photoList: readonly VisitPhoto[];
  /**
   * The answer was recorded through the older call before the evidence and reason rules reached it, and is kept
   * exactly as it was: the close does not hold it to them. Its next edit or resubmit is held to them, and the marker
   * goes (ACA-865).
   */
  recordedBeforeEvidenceRule?: true;
  recheck?: RecheckFinding;
  /** The finding recorded on this item during this visit. */
  findingId?: string;
}

export interface VisitFinding {
  id: string;
  itemId: string;
  textKey: string;
  severity: FindingSeverity;
  /** What the inspector saw, in their words. */
  what: string;
  replyBy: IsoDate;
  /** A key of the pack's standards (`OVERSIGHT_TEXT_KEYS.standard`). */
  standardKey: string;
  /** The photos of the place, as for `ChecklistItem.photoList`. */
  photoList: readonly VisitPhoto[];
  /** The corrective action it became, once the report was sent. */
  correctiveActionId?: string;
  /** A finding outside the checklist: `itemId` is a made-up id (`extra_<n>`) and there is no item. */
  outsideChecklist?: boolean;
  /** Where the severity came from: the pack's default, or the inspector raised it (never lowered). */
  severitySource?: "pack" | "raised";
  fixedWhileThere?: boolean;
  academyTold?: boolean;
  /** A pin on the venue's plan, where the academy has one (0 to 1 across and down). */
  space?: { x: number; y: number };
  /** The inspector picked "Other" for a finding outside the checklist: the supervisor places it. */
  needsPlacing?: boolean;
}

/** The inspector's "I was offered and accepted nothing", or what was offered (role only, short text). */
export interface IntegrityLine {
  offered: "none" | "declared";
  /** 1 to 300 characters, never a person; only with `declared`. */
  declaration?: string;
}

export interface VisitReport {
  closedAt: ClockTime;
  counts: Record<ChecklistAnswer, number>;
  /** Earlier findings the report closes, by item id. */
  closes: readonly string[];
  signature: "signed" | "declined";
  representativeNote?: string;
  /** What the academy did at the close: `received`, `declined` or `refused` to sign. */
  receipt?: "received" | "declined" | "refused";
  representative?: Representative;
  /** How strong the proof behind the receipt is: `hand_phone` when signed on the inspector's phone (flagged). */
  assurance?: AssuranceLevel;
  integrity?: IntegrityLine;
  /** The stamp that closed the visit. */
  closeStampId?: string;
}

/** How long an academy has to reply to a finding of each severity. */
export interface SeverityRule {
  severity: FindingSeverity;
  replyDays?: number;
  replyHours?: number;
}

export interface VisitChecklist {
  inspection: InspectionRow;
  academy: {
    licence: { number: string; status: LicenceStatus; validTo?: IsoDate };
    band: Band;
    score: number | null;
  };
  /** The adult who meets the inspector (the academy's owner). */
  contact: {
    name: LocalizedText;
    initials: string;
    picture?: PersonPicture;
    role: "owner";
    phone?: string;
  } | null;
  state: "not_started" | "in_progress" | "closed";
  startedAt?: ClockTime;
  moved?: { from: ClockTime; agreedOn: IsoDate };
  /** The day the academy was told of the visit; absent for an unannounced one. */
  academyToldOn?: IsoDate;
  noticeWorkingDays?: number;
  packVersion: string;
  sections: readonly { key: ChecklistSectionKey; items: readonly ChecklistItem[] }[];
  totals: { items: number; answered: number; fromRecords: number; openFindings: number };
  /** Findings recorded during this visit. */
  findings: readonly VisitFinding[];
  severityRules: readonly SeverityRule[];
  /** The caller is the visit's inspector and may answer. */
  canAnswer: boolean;
  /** Why the caller cannot start it yet, when they could otherwise. */
  startBlocked?: "not_today";
  report?: VisitReport;
  /** The kind of visit, in the nine of `VISIT_KINDS` (`inspection.kind` is the older vocabulary). */
  visitKind?: VisitKind;
  /** The pack snapshot the visit pinned: answers are keyed `(pack.packVersionId, itemId)`. */
  pack?: ChecklistPackRef;
  /** Visit mode: not started, active, paused or closed. */
  mode?: VisitModeState["mode"];
  /** The proof of presence: whether the lock is on, what the place is, and what the start stamp said. */
  presence?: {
    lock: "on" | "off";
    placeKind: PlaceKind;
    startAllowed: boolean;
    stampId?: string;
    place?: StampPlaceState;
  };
  /** The visit was taken from its inspector. */
  reassignedAt?: IsoDateTime;
  /** The handshake with the academy at the start and at the close. */
  handshake?: {
    start: "not_started" | "confirmed" | "skipped" | "refused";
    close: "not_started" | "confirmed" | "skipped" | "refused";
  };
}

export interface AnswerChecklistItemInput extends Idempotent {
  inspectionId: string;
  itemId: string;
  answer: ChecklistAnswer;
  note?: string;
  /**
   * The photos the item holds after this answer, replacing the list: names with no file here, the
   * uploaded ones in `photoFileIds`. Leave both out to keep the photos as they are.
   */
  photos?: readonly string[];
  /**
   * Uploaded photos (purpose `visit_photo`, at most 6 with `photos`, each `clean`). A photo the
   * server's check refuses (`photo_refused`) is `invalid_argument` at `photoFileIds`.
   */
  photoFileIds?: readonly string[];
}

export interface RecordFindingInput extends Idempotent {
  inspectionId: string;
  /** The item the finding is on. Absent for a finding outside the checklist (then `standardKey` is needed). */
  itemId?: string;
  /**
   * Absent: the pack's severity for the item. When sent with `packVersionId` it can only raise the pack's
   * (`invalid_argument` at `severity` for a lower one); without `packVersionId` the older rule holds
   * (the inspector chooses).
   */
  severity?: FindingSeverity;
  what: string;
  photos?: readonly string[];
  /** Uploaded photos, as for `AnswerChecklistItemInput`. */
  photoFileIds?: readonly string[];
  /** The standard a finding outside the checklist belongs to (`OVERSIGHT_TEXT_KEYS.standard`), or `other` for the supervisor to place. */
  standardKey?: string;
  /** A pin on the venue's plan, 0 to 1 across and down. */
  space?: { x: number; y: number };
  /** "Fixed while I was there". */
  fixedWhileThere?: boolean;
  /** "The academy's person was told". */
  academyTold?: boolean;
  /** The pack snapshot the visit pinned; another is `failed_precondition` `pack_version_mismatch`. */
  packVersionId?: string;
}

export interface StartVisitInput extends Idempotent {
  inspectionId: string;
  /** The start stamp (`stampVisit`, kind `start`). With the presence lock on, a start needs one with `startAllowed`. */
  stampId?: string;
}

export interface CloseVisitInput extends Idempotent {
  inspectionId: string;
  /** The older form: `signed` or `declined`. Send `receipt` instead. */
  signature?: "signed" | "declined";
  /**
   * What the academy did at the close: signed "Received", declined, or refused to sign (recorded; it does
   * not stop the close). One of `signature` and `receipt` is needed.
   */
  receipt?: "received" | "declined" | "refused";
  /** Who stood for the academy, from the close handshake or as given. */
  representative?: Representative;
  representativeNote?: string;
  /** The academy signed on the inspector's phone: the weakest form, flagged (`hand_phone`). */
  handPhone?: boolean;
  integrity?: IntegrityLine;
  /** The final proof of place and time. */
  stampId?: string;
}

/**
 * The key the signed-in inspector's device seals its outbox with (IN-7). The server keeps one key
 * per official and gives it only to that official's own session; the device holds it in memory
 * only (never in storage, a cache, a log or the outbox itself) and asks again after a reload.
 * Every entry the device keeps is AES-256-GCM sealed under it and bound to the official, so an
 * outbox read without the session is ciphertext (`@academorix/oversight-api/device-vault`).
 */
export interface InspectorDeviceKey {
  /** Names the key: a sealed entry carries it, so a later key can tell the entry is not its own. */
  keyId: string;
  /** 32 random bytes as base64url (AES-256-GCM). Never kept on the device. */
  key: string;
  /** The official it was given to: every sealed entry is bound to this id. */
  officialId: string;
  issuedAt: IsoDateTime;
  /** After it the device asks again; the same `keyId` is answered while the key is not rotated. */
  expiresAt: IsoDateTime;
  /**
   * The key the server's last rotation retired (every 30 days), handed for 14 days after it so the
   * device re-seals what it still holds under it (`device-vault` `rekeyDeviceOutbox`); then `null`.
   * Never used to seal anything new.
   */
  previous?: InspectorDeviceKeyPrevious | null;
}

/** A retired device key, handed beside the current one for re-sealing only. */
export interface InspectorDeviceKeyPrevious {
  keyId: string;
  /** 32 bytes as base64url, like `InspectorDeviceKey.key`. Never kept on the device. */
  key: string;
  /** When the rotation retired it. */
  retiredAt: IsoDateTime;
}

/** The inspector app: the caller's own day. What waits on the phone is the app's own outbox. */
export interface InspectorHome {
  inspector: OfficialRef;
  officeIds: readonly string[];
  today: IsoDate;
  /** The caller's visits of today, in the order of the day. */
  visits: readonly RouteStop[];
  /** The caller's next visits after today. */
  next: readonly InspectionRow[];
  /** What was sent today: the visits whose report has arrived. */
  sent: readonly { inspectionId: string; academy: AcademyRef; at: ClockTime; findings: number }[];
  /** Findings the caller recorded today. */
  findings: readonly (VisitFinding & { inspectionId: string; academy: AcademyRef })[];
}

export type CorrectiveStatus = "waiting" | "replied" | "overdue" | "accepted";

export interface CorrectiveActionRow {
  id: string;
  /** The action's number as the authority writes it. */
  number: string;
  /** The finding's words: a key under `oversight.corrective.title.` or a checklist item's key. */
  title: TextRef;
  academy: AcademyRef;
  officeId: string;
  severity: FindingSeverity;
  raisedOn: IsoDate;
  replyBy: IsoDate;
  status: CorrectiveStatus;
  /** Days past the reply date, for an overdue action. */
  overdueDays?: number;
  inspector: OfficialRef;
  /** The caller may accept the reply, ask again or reopen. */
  canDecide: boolean;
}

export interface CorrectiveActionsQuery {
  /** An office id or an area id inside reach. */
  scope?: string;
  severity?: FindingSeverity;
  inspectorId?: string;
  status?: CorrectiveStatus;
  /** Matches an academy's name or an action's number. */
  q?: string;
  cursor?: string;
  /** 1 to 100; the server's default is 20. */
  limit?: number;
}

export interface CorrectiveActionsView {
  /** Counted over the scope, before the other filters; named academies or not. */
  summary: {
    open: number;
    bySeverity: Record<FindingSeverity, number>;
    waiting: number;
    replied: number;
    overdue: number;
    acceptedThisMonth: number;
  };
  /** Overdue first, then replies to decide, then the ones waiting; the most severe first. */
  items: readonly CorrectiveActionRow[];
  /** Rows matching the query, named or not. */
  total: number;
  nextCursor?: string;
  inspectors: readonly OfficialRef[];
  canExport: boolean;
}

export interface CorrectiveAttachment {
  name: TextRef;
  /** `blocked`: it named children, so it was not opened or kept. */
  state: "kept" | "blocked";
}

export interface CorrectiveEntry {
  id: string;
  kind:
    | "raised"
    | "reply"
    | "asked_again"
    | "overdue_alert"
    | "figure"
    | "visit_planned"
    | "accepted"
    | "reopened"
    | "added_to_case";
  on: IsoDate;
  time?: ClockTime;
  by?: OfficialRef;
  /** A sentence of the sample world, as a key under `oversight.corrective.text.`. */
  text?: TextRef;
  /** Words an official typed. */
  message?: string;
  attachments?: readonly CorrectiveAttachment[];
  inspectionId?: string;
  caseId?: string;
  /** The academy does not see this entry (an unannounced visit still to come). */
  hiddenFromAcademy?: boolean;
}

export interface CorrectiveActionDetail extends CorrectiveActionRow {
  areaId: string;
  /** What the inspector saw, for a finding recorded in a visit here. */
  what?: string;
  photos: readonly string[];
  /** Where it comes from: a visit, or a step of a case. */
  from: {
    inspectionId?: string;
    caseId?: string;
    caseNumber?: string;
    on: IsoDate;
    by?: OfficialRef;
  };
  standardKey: string;
  packVersion: string;
  /** Where the action stands, in one sentence. */
  headline?: TextRef;
  /** Counts from the academy's own records. Never a name. */
  figures?: { text: TextRef; source: TextRef };
  /** Oldest first. */
  history: readonly CorrectiveEntry[];
  /** A case of the academy the action can be added to, when the caller may issue case steps. */
  caseToAdd?: { id: string; number: string };
  addedToCase?: { id: string; number: string };
  canAddToCase: boolean;
}

export interface DecideCorrectiveActionInput extends Idempotent {
  actionId: string;
  /** `accept` closes it with the evidence sent; `reopen` takes an accepted one back. */
  decision: "accept" | "ask_again" | "reopen";
  message?: string;
}

/**
 * The audit events a device reports about itself once it is online (ACA-862). Today one: the
 * signed-in official discarded another official's sealed items from a shared device (IN-6).
 */
export type DeviceAuditEventKind = "inspection.foreign_unsent.discarded";

/** The fields a device audit event may carry, and no other: never an item, its content or a key. */
export const DEVICE_AUDIT_EVENT_FIELDS = [
  "event",
  "clientEventId",
  "actorId",
  "stepUpId",
  "count",
  "officialIds",
  "deletionDay",
] as const;

/**
 * What the device queued when the signed-in official discarded another official's sealed items:
 * who, the step-up that allowed it, how many, whose and the day. Ids, a count and a day only.
 */
export interface DeviceAuditEvent {
  event: DeviceAuditEventKind;
  /** Made on the device at the discard (`dev_` and base64url): the event's own id. */
  clientEventId: string;
  /** The official who discarded them: the caller's own id, else `not_found`. */
  actorId: string;
  /**
   * The step-up that allowed it: `stp_` and 32 hex digits of the session and its window's end
   * (`core/step-up-id.ts`). The server makes it again from its own step-up records of the caller;
   * a line whose id it does not find (or whose day is outside that session) carries the detail
   * `step_up_unverified`, so the reference is never read as proof (ACA-2620).
   */
  stepUpId: string;
  /** How many items were deleted (1 to 10000). */
  count: number;
  /** The officials whose items they were, each once (1 to 50), all of the caller's authority. */
  officialIds: readonly string[];
  /** The day they were deleted from the device, in the server's clock of the step-up's answer. */
  deletionDay: IsoDate;
}

/** The server's receipt of a device audit event. */
export interface DeviceEventReceipt {
  clientEventId: string;
  /** The audit line that records it. */
  auditId: string;
  /** `false` when the event was reported before: the first line stands and nothing is added. */
  recorded: boolean;
}

export interface FieldApi {
  /** A day's visits as each inspector's route, with travel between the stops. */
  getInspectionRoute(query: RouteQuery): Promise<RouteView>;
  /** Sends the day's route to the inspector's phone. Needs `can.planInspections`. */
  sendRouteToPhone(
    input: { date: IsoDate; inspectorId: string } & Idempotent,
  ): Promise<{ sentAt: IsoDateTime }>;
  /** The inspector app's home: the caller's own day. Needs `can.conductInspections`. */
  getInspectorHome(): Promise<InspectorHome>;
  /**
   * The key the caller's device seals its outbox with. Needs `can.conductInspections`; the
   * caller's own key only. Never cached on the client (`gcTime: 0`).
   */
  getInspectorDeviceKey(): Promise<InspectorDeviceKey>;
  /**
   * Records an audit event the caller's device queued while offline (ACA-862): the discard of
   * another official's sealed items. Needs `can.conductInspections`. Idempotent on
   * `clientEventId`: a replay answers the first receipt with `recorded: false` and adds no line.
   * Only `DEVICE_AUDIT_EVENT_FIELDS` are taken (`invalid_argument` names any other field); an actor
   * other than the caller, or an official outside the caller's authority, is `not_found`. The
   * `stepUpId` is checked against the caller's own step-up records (ACA-2620): one the server does
   * not hold is still recorded (the items are gone either way) with the detail `step_up_unverified`.
   * The line names the other officials (`AuditEntry.officials`), never their ids in its words.
   */
  reportDeviceEvent(input: DeviceAuditEvent & Idempotent): Promise<DeviceEventReceipt>;
  /** A visit's checklist. */
  getVisitChecklist(query: { inspectionId: string }): Promise<VisitChecklist>;
  /**
   * Records the arrival. `failed_precondition` with reason `not_today`, `already_started` or, with the
   * presence lock on, `place_not_confirmed`.
   */
  startVisit(input: StartVisitInput): Promise<VisitChecklist>;
  /** `failed_precondition` with reason `not_started` or `visit_closed`. */
  answerChecklistItem(input: AnswerChecklistItemInput): Promise<VisitChecklist>;
  /** Records a finding on an item and answers it "not met". */
  recordFinding(input: RecordFindingInput): Promise<VisitChecklist>;
  /**
   * Closes the visit. `failed_precondition` with reason `items_unanswered`, `evidence_missing` or
   * `reason_missing` (`getVisitClosePreview` lists what blocks it).
   */
  closeVisit(input: CloseVisitInput): Promise<VisitChecklist>;
  /** Corrective actions across the academies in reach. */
  listCorrectiveActions(query?: CorrectiveActionsQuery): Promise<CorrectiveActionsView>;
  getCorrectiveAction(query: { actionId: string }): Promise<CorrectiveActionDetail>;
  /** Needs `can.reviewCorrectiveActions`. `failed_precondition` with reason `wrong_status`. */
  decideCorrectiveAction(input: DecideCorrectiveActionInput): Promise<CorrectiveActionDetail>;
  /** Needs `can.issueCaseSteps` and an open case of the academy (`failed_precondition`, `no_case`). */
  addCorrectiveActionToCase(
    input: { actionId: string } & Idempotent,
  ): Promise<CorrectiveActionDetail>;
}
