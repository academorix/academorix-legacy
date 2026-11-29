import type {
  AcademyRef,
  ClockTime,
  Idempotent,
  InspectionStatus,
  IsoDate,
  IsoDateTime,
  LngLat,
  OfficialRef,
  Page,
  PageQuery,
  TextRef,
} from "./common";
import type { InspectionRow } from "./inspections";
import type { PlaceKind } from "./checklist-packs";

/*
 * INSPECTIONS domain, the proof of presence (PRESENCE-AND-PROOF.md, OVERSIGHT-INSPECTION-IMPACT.md
 * section 3.10). A visit starts on site: the phone signs the server's one-time challenge with the key
 * bound to it after Face ID, and the server decides "at the place or not" from the position and the
 * outline plus a margin. **No biometric data is ever sent or stored**: a bound device is a key id
 * and a name; what the server learns is "this account, this phone, the phone's owner present".
 *
 * - The lock is a check, never a wall without a door: the sixteen ways through (`PRESENCE_CASES`)
 *   each name the call that records them, and every way is counted in the reports.
 * - Location is read only at an event: the start, each piece of evidence and the end. There is no
 *   trail between events. A phone that declines to give a place says why (`placeDeclined`).
 * - The lock is behind a flag (`VisitRules.presenceLock`). While it is off a start off site is
 *   allowed and flagged; while it is on `startVisit` refuses without `startAllowed`.
 * - The web inspector follows the lock with a passkey (`web_passkey`): lower assurance, shown to
 *   reviewers, never blocking (owner question 1, assumed).
 */

/** How strong the proof of who is. `hand_phone` is the academy signing on the inspector's phone (weakest, flagged). */
export const ASSURANCE_LEVELS = [
  "native_attested",
  "web_passkey",
  "passcode",
  "hand_phone",
] as const;
export type AssuranceLevel = (typeof ASSURANCE_LEVELS)[number];

export type StampKind = "start" | "evidence" | "close";

/** How the place was shown: the position, the academy's rotating licence code, a photo of the entrance, or a supervisor's code. */
export type StampMethod = "position" | "licence_code" | "entrance_photo" | "supervisor_code";

export type StampPlaceState = "at_place" | "by_code" | "off_site" | "declined";

/** A position at the moment of the event, never kept as a trail. */
export interface DevicePlace {
  at: LngLat;
  accuracyM: number;
}

/** What the phone says about itself. A failed check never blocks: it flags the event for review. */
export interface StampSignals {
  mockLocation?: boolean;
  attestation?: "ok" | "failed" | "unavailable";
  /** Face ID failed and the phone's passcode was used. */
  passcodeFallback?: boolean;
  /** The picture came from the gallery, not the camera. */
  fromGallery?: boolean;
  /** The challenge was signed with no signal and sent later. */
  offline?: boolean;
  /** The device clock against the last server time it saw, in seconds. */
  clockOffsetSeconds?: number;
  /** The faces or fingerprints enrolled on the phone changed since it was bound. */
  biometricsChanged?: boolean;
}

export type StampFlag =
  | "off_site"
  | "mock_location"
  | "attestation_failed"
  | "passcode_fallback"
  | "gallery_picture"
  | "offline"
  | "clock_off"
  | "weak_accuracy"
  | "place_declined"
  | "biometrics_changed"
  | "web_assurance";

export type ChallengePurpose = "start" | "evidence" | "close" | "handshake";

export interface IssuePresenceChallengeInput extends Idempotent {
  purpose: ChallengePurpose;
  /** The visit the proof is for. */
  inspectionId: string;
}

/** A one-time challenge. It works once and for a short time; a replay is `failed_precondition` `challenge_used`. */
export interface PresenceChallenge {
  challengeId: string;
  /** Base64url bytes to sign. */
  challenge: string;
  purpose: ChallengePurpose;
  inspectionId: string;
  expiresAt: IsoDateTime;
}

export interface StampVisitInput extends Idempotent {
  inspectionId: string;
  kind: StampKind;
  challengeId: string;
  /** The device's signature of the challenge. The demo's simulated passkey signs with `demoAssertionOf`. */
  assertion: string;
  place?: DevicePlace;
  /** The phone could not give a place: the reason is kept, the stamp is flagged. */
  placeDeclined?: { reason: "no_signal" | "indoors" | "permission_refused" | "other" };
  method: StampMethod;
  /** `entrance_photo`: the uploaded picture of the entrance (purpose `visit_photo`). */
  entrancePhotoFileId?: string;
  /** `supervisor_code`: the one-time code a supervisor's approval gave. */
  supervisorCode?: string;
  deviceTime: IsoDateTime;
  /** The device's own sequence number; a repeat answers the first result. */
  seq: number;
  signals?: StampSignals;
  /** A mystery visit: no academy-side effect, no handshake. */
  silent?: boolean;
}

export interface StampRef {
  stampId: string;
}

/** What the server decided from a stamp. */
export interface StampResult {
  stampId: string;
  kind: StampKind;
  place: StampPlaceState;
  /** From the position to the outline (0 inside it); `null` when no position was given. */
  distanceM: number | null;
  accuracyM: number | null;
  flags: readonly StampFlag[];
  assurance: AssuranceLevel;
  serverReceivedAt: IsoDateTime;
  deviceTime: IsoDateTime;
  /** A start may go on: at the place or by a code, or the lock is off. `startVisit` refuses without it. */
  startAllowed: boolean;
  silent?: boolean;
}

export interface ProofStamp extends StampResult {
  seq: number;
  method: StampMethod;
  deviceId: string;
}

export interface CheckPlaceInput {
  inspectionId: string;
  place: DevicePlace;
}

/** The distance and whether the start is unlocked. Read-only: nothing is recorded. */
export interface PlaceCheck {
  state: "at_place" | "near" | "off_site";
  distanceM: number;
  marginM: number;
  accuracyM: number;
  canStart: boolean;
  lock: "on" | "off";
  placeKind: PlaceKind;
  /** Where "Navigate" goes. */
  navigateTo: LngLat;
}

export interface ConfirmPlaceByCodeInput extends Idempotent {
  inspectionId: string;
  /** The code on the academy's own screen (rotating). */
  code: string;
}

export interface PlaceCodeProof {
  inspectionId: string;
  confirmedAt: IsoDateTime;
  /** Attempts left before the code is refused for a while. */
  attemptsLeft: number;
}

export interface ProposeVisitPlaceInput extends Idempotent {
  inspectionId: string;
  place: DevicePlace;
  /** The photo of the new sign (purpose `visit_photo`). */
  signFileId: string;
}

export type PlaceProposalState = "waiting" | "accepted" | "rejected";

export interface PlaceProposal {
  proposalId: string;
  inspectionId: string;
  state: PlaceProposalState;
  /** From the branch on the licence to where the inspector stands. */
  distanceM: number;
  /** The finding the system opened ("address differs from the licence"). */
  finding: "address_differs";
  proposedAt: IsoDateTime;
  decidedBy?: OfficialRef;
  decidedAt?: IsoDateTime;
}

export interface DecideVisitPlaceInput extends Idempotent {
  proposalId: string;
  decision: "accept" | "reject";
  /** 10 to 500 characters; never a person. */
  reason?: string;
}

export interface RecordAttemptedVisitInput extends Idempotent {
  inspectionId: string;
  /** The photo of the closed gate (purpose `visit_photo`). */
  gateFileId: string;
  reason: "closed_gate" | "nobody_there" | "locked";
}

export interface AttemptedVisit {
  attemptId: string;
  inspectionId: string;
  /** Attempts at this academy, counted over the authority's period. */
  attempts: number;
  attemptsBeforeNotice: number;
  revisitSuggested: boolean;
  /** A notice went out because the authority's number of attempts was reached. */
  noticeSent: boolean;
}

export type AcademyPersonRole = "owner" | "manager" | "coach" | "reception" | "security" | "other";

export type ReportedExceptionKind = "appears_permanently_closed" | "entry_refused";

export interface ReportVisitExceptionInput extends Idempotent {
  inspectionId: string;
  kind: ReportedExceptionKind;
  /** `appears_permanently_closed`: the picture of the place (purpose `visit_photo`). */
  evidenceFileId?: string;
  /** `entry_refused`: who refused, by role. */
  refusedByRole?: AcademyPersonRole;
  /** `entry_refused`: the name as given, an adult's, optional. Never a child. */
  nameAsGiven?: string;
  /** Up to 300 characters; never a person. */
  note?: string;
}

export type VisitExceptionKind =
  | "place_proposal"
  | "attempted_visit"
  | "appears_permanently_closed"
  | "entry_refused"
  | "start_approval"
  | "cannot_make"
  | "conflict"
  | "help_requested"
  | "incident_measure";

export type VisitExceptionDecision = "confirm" | "dismiss" | "acknowledge" | "lift";

export interface VisitException {
  id: string;
  kind: VisitExceptionKind;
  inspectionId: string;
  academy: AcademyRef;
  inspector: OfficialRef;
  at: IsoDateTime;
  state: "open" | "decided";
  decision?: VisitExceptionDecision | "accept" | "reject" | "approve";
  decidedBy?: OfficialRef;
  decidedAt?: IsoDateTime;
  /** The reason the decider gave (10 to 500 characters, never a person), kept with the decision. */
  decisionReason?: string;
  /** One sentence as a key under `oversight.visitException.` (`OVERSIGHT_TEXT_KEYS.visitException`). */
  summary: TextRef;
  /** It is counted in the reports of off-site starts and exceptions. */
  counted: boolean;
  /** The caller may decide it (the capability its kind needs, and not their own). */
  canDecide: boolean;
  detail?: {
    distanceM?: number;
    refusedByRole?: AcademyPersonRole;
    attempts?: number;
    measureEndsAt?: IsoDateTime;
    secondPersonDueBy?: IsoDateTime;
    /** `place_proposal`: the proposal `decideVisitPlace` decides (the exception itself has no decision call). */
    proposalId?: string;
    /** `start_approval`: why the inspector asks, as they wrote it (10 to 500 characters, never a person). */
    reason?: string;
    /** `help_requested`: where the inspector was when they asked, if they shared it. The deciding supervisor sees it, nobody else; it is kept only while the request is open and goes when it is acknowledged. */
    place?: DevicePlace;
  };
}

export interface VisitExceptionCountsQuery {
  /** A day (`YYYY-MM-DD`): exceptions from this day on. */
  from?: IsoDate;
  /** A day: exceptions up to and including this day. */
  to?: IsoDate;
}

export interface VisitExceptionCount {
  kind: VisitExceptionKind;
  total: number;
  /** Still waiting for the office. */
  open: number;
}

/** What the reports say of the ways through the lock: every kind counted, and the starts that were not at the place. */
export interface VisitExceptionCounts {
  from?: IsoDate;
  to?: IsoDate;
  total: number;
  open: number;
  /** Every kind, a kind with none included (zeros), in the order of `VISIT_EXCEPTION_KINDS`. */
  byKind: readonly VisitExceptionCount[];
  /** Start stamps off site, whether the lock was off (flagged) or a way through was used. */
  offSiteStarts: number;
}

/** The kinds of exception, in the order the reports and the inbox list them. */
export const VISIT_EXCEPTION_KINDS = [
  "place_proposal",
  "attempted_visit",
  "appears_permanently_closed",
  "entry_refused",
  "start_approval",
  "cannot_make",
  "conflict",
  "help_requested",
  "incident_measure",
] as const satisfies readonly VisitExceptionKind[];

export interface ListVisitExceptionsQuery extends PageQuery {
  kind?: VisitExceptionKind;
  state?: "open" | "decided";
  inspectorId?: string;
}

export interface DecideVisitExceptionInput extends Idempotent {
  exceptionId: string;
  decision: VisitExceptionDecision;
  /** 10 to 500 characters; never a person. */
  reason?: string;
}

export type CannotMakeReason =
  | "accident"
  | "breakdown"
  | "illness"
  | "family_emergency"
  | "weather"
  | "other";

export interface CannotMakeVisitInput extends Idempotent {
  inspectionId: string;
  reason: CannotMakeReason;
  /** The safety prompt was shown and answered ("Are you safe?"). */
  safetyAcknowledged: boolean;
}

export interface CannotMakeResult {
  exceptionId: string;
  inspectionId: string;
  returnedToPool: boolean;
  /** The day's route was worked out again without the stop. */
  routeReplanned: boolean;
  at: IsoDateTime;
}

export interface DeclareConflictInput extends Idempotent {
  inspectionId: string;
  kind: "family" | "financial" | "former_employer" | "other";
}

export interface ConflictDeclaration {
  exceptionId: string;
  inspectionId: string;
  academy: AcademyRef;
  /** The planner reads it: this inspector is not sent to this academy again. */
  at: IsoDateTime;
}

export interface RequestSupervisorApprovalInput extends Idempotent {
  inspectionId: string;
  /** 10 to 500 characters; never a person. */
  reason: string;
}

export interface ApproveVisitStartInput extends Idempotent {
  exceptionId: string;
  /** 10 to 500 characters; never a person. */
  reason: string;
}

/** The one-time code a supervisor gives the inspector. It is shown once and works once. */
export interface StartApproval {
  exceptionId: string;
  code: string;
  expiresAt: IsoDateTime;
  approvedBy: OfficialRef;
}

export interface RescheduleVisitInput extends Idempotent {
  inspectionId: string;
  date: IsoDate;
  time: ClockTime;
  reason: "interrupted" | "academy_closed" | "inspector_unavailable" | "other";
}

export interface VisitRescheduled {
  inspection: InspectionRow;
  previous: { date: IsoDate; time: ClockTime };
  status: InspectionStatus;
}

/* ------------------------------------------------------------------ the sixteen cases */

/** The sixteen ways through the lock (PRESENCE-AND-PROOF.md section 4), in the document's order. */
export const PRESENCE_CASES = [
  "not_there_yet",
  "weak_signal",
  "not_at_this_address",
  "nobody_there",
  "appears_permanently_closed",
  "entry_refused",
  "not_safe",
  "cannot_make_it",
  "reassigned",
  "conflict_of_interest",
  "interrupted",
  "refuses_to_sign",
  "no_signal_or_phone",
  "no_fixed_place",
  "tampering_suspected",
  "anything_else",
] as const;
export type PresenceCase = (typeof PRESENCE_CASES)[number];

/** The call (or state) that records each case, as the document's section 3.10 names them. */
export const PRESENCE_CASE_CALLS: Readonly<Record<PresenceCase, readonly string[]>> = {
  not_there_yet: ["checkPlace"],
  weak_signal: ["confirmPlaceByCode", "stampVisit"],
  not_at_this_address: ["proposeVisitPlace", "decideVisitPlace"],
  nobody_there: ["recordAttemptedVisit"],
  appears_permanently_closed: ["reportVisitException", "decideVisitException"],
  entry_refused: ["reportVisitException"],
  not_safe: ["requestHelp"],
  cannot_make_it: ["cannotMakeVisit"],
  reassigned: ["getVisitChecklist"],
  conflict_of_interest: ["declareConflict"],
  interrupted: ["pauseVisit", "resumeVisit", "rescheduleVisit"],
  refuses_to_sign: ["closeVisit"],
  no_signal_or_phone: ["getVisitPack", "stampVisit", "listBoundDevices"],
  no_fixed_place: ["getVisitPack"],
  tampering_suspected: ["stampVisit"],
  anything_else: ["requestSupervisorApproval", "approveVisitStart"],
};

/** The reasons a presence call refuses with (`failed_precondition` unless the spec says otherwise). */
export const PRESENCE_REASONS = [
  "place_not_confirmed",
  "challenge_used",
  "challenge_expired",
  "code_not_confirmed",
  "device_not_bound",
  "assertion_invalid",
  "code_attempts",
  "safety_unconfirmed",
  "wrong_kind",
  "conflict_of_interest",
] as const;
export type PresenceReason = (typeof PRESENCE_REASONS)[number];

/* ------------------------------------------------------------------ device binding */

export type DeviceKind = "native" | "web";
export type DevicePlatform = "ios" | "android" | "web";

/** A phone or browser bound to an account: a name and a key id. Never a face, a fingerprint or the key itself. */
export interface BoundDevice {
  id: string;
  name: string;
  kind: DeviceKind;
  platform: DevicePlatform;
  state: "active" | "rebind_pending" | "ended";
  boundAt: IsoDateTime;
  lastUsedAt?: IsoDateTime;
  /** What the operating system said about the app and the device when it was bound. */
  attestation: "ok" | "failed" | "unavailable" | "not_applicable";
  owner: OfficialRef;
}

export interface BeginDeviceBindingInput extends Idempotent {
  name: string;
  kind: DeviceKind;
  platform: DevicePlatform;
}

/** The options a device needs to make its key (the shape of a WebAuthn creation request). */
export interface DeviceBindingChallenge {
  bindingId: string;
  challenge: string;
  relyingParty: { id: string; name: string };
  expiresAt: IsoDateTime;
}

export interface CompleteDeviceBindingInput extends Idempotent {
  bindingId: string;
  /** The id of the new key; the server stores only this and the public half. */
  publicKeyId: string;
  attestation?: "ok" | "failed" | "unavailable";
}

export interface RebindRequest {
  id: string;
  device: BoundDevice;
  official: OfficialRef;
  reason: "new_phone" | "biometrics_changed" | "lost" | "other";
  state: "waiting" | "approved" | "declined";
  requestedAt: IsoDateTime;
  decidedBy?: OfficialRef;
  decidedAt?: IsoDateTime;
}

export interface BoundDevices {
  devices: readonly BoundDevice[];
  rebinds: readonly RebindRequest[];
  /** The caller may read every official's devices and decide rebinds. */
  canApprove: boolean;
}

export interface ListBoundDevicesQuery {
  /** `authority`: every official's (needs `can.reviewVisits`); the default is the caller's own. */
  scope?: "mine" | "authority";
}

export interface RequestRebindInput extends Idempotent {
  deviceId: string;
  reason: RebindRequest["reason"];
}

export interface ApproveRebindInput extends Idempotent {
  rebindId: string;
  decision: "approve" | "decline";
}

export interface PresenceApi {
  /** A one-time challenge for a stamp or a handshake. Owned by identity. */
  issuePresenceChallenge(input: IssuePresenceChallengeInput): Promise<PresenceChallenge>;
  /**
   * The proof of an event: signs a challenge with the bound device's key and says where and when. The
   * server decides `at_place`, `by_code`, `off_site` or `declined`. `failed_precondition` with reason
   * `challenge_used`, `challenge_expired`, `code_not_confirmed` or `device_not_bound`;
   * `permission_denied` with reason `assertion_invalid`.
   */
  stampVisit(input: StampVisitInput): Promise<StampResult>;
  /** How far the inspector is from the place and whether the start is unlocked. Read-only. */
  checkPlace(input: CheckPlaceInput): Promise<PlaceCheck>;
  /** Weak signal or indoors: the code on the academy's rotating display. `code_invalid` after the attempts. */
  confirmPlaceByCode(input: ConfirmPlaceByCodeInput): Promise<PlaceCodeProof>;
  /** "It is not here": proposes the right place with a photo of the new sign; opens "address differs". */
  proposeVisitPlace(input: ProposeVisitPlaceInput): Promise<PlaceProposal>;
  /** The office decides a proposed place. Needs `can.reviewVisits`. */
  decideVisitPlace(input: DecideVisitPlaceInput): Promise<PlaceProposal>;
  /** Nobody there or closed: counts an attempt for the academy and may send a notice. */
  recordAttemptedVisit(input: RecordAttemptedVisitInput): Promise<AttemptedVisit>;
  /** Looks permanently closed, or entry was refused. The first is never automatic: a licensing officer decides. */
  reportVisitException(input: ReportVisitExceptionInput): Promise<VisitException>;
  /** Exceptions and decisions waiting for the office. Needs `can.reviewVisits`. */
  listVisitExceptions(query?: ListVisitExceptionsQuery): Promise<Page<VisitException>>;
  /**
   * The exceptions counted by kind (and the starts off site) over a period and the caller's reach, for the reports
   * and the inbox's kinds. Needs `can.reviewVisits` or the `reports` section. `invalid_argument` for a day that
   * is not one or a period that ends before it starts.
   */
  getVisitExceptionCounts(query?: VisitExceptionCountsQuery): Promise<VisitExceptionCounts>;
  /**
   * Decides an exception: a closure needs `can.decideClosures`, an immediate measure a second person
   * (`same_approver` for the one who started it). `invalid_argument` with reason `wrong_kind` for a place
   * proposal or a start approval (they have their own calls).
   */
  decideVisitException(input: DecideVisitExceptionInput): Promise<VisitException>;
  /** "I can't make this visit": the visit goes back to the pool and the day's route is worked out again. */
  cannotMakeVisit(input: CannotMakeVisitInput): Promise<CannotMakeResult>;
  /** A conflict of interest found on site: the visit is reassigned and the declaration kept. */
  declareConflict(input: DeclareConflictInput): Promise<ConflictDeclaration>;
  /** Anything the table does not cover: asks the supervisor to approve the start. */
  requestSupervisorApproval(input: RequestSupervisorApprovalInput): Promise<VisitException>;
  /** The supervisor approves from the office: a one-time code and a reason, counted. Step-up `approval`. */
  approveVisitStart(input: ApproveVisitStartInput): Promise<StartApproval>;
  /** The same day or another: an interrupted visit moves. */
  rescheduleVisit(input: RescheduleVisitInput): Promise<VisitRescheduled>;
  /** The caller's own bound devices (or every official's with `scope: "authority"`) and the rebinds waiting. */
  listBoundDevices(query?: ListBoundDevicesQuery): Promise<BoundDevices>;
  /** Starts binding this device to the caller's account. Step-up `security_setting`. */
  beginDeviceBinding(input: BeginDeviceBindingInput): Promise<DeviceBindingChallenge>;
  /** Stores the new key's id. Step-up `security_setting`. */
  completeDeviceBinding(input: CompleteDeviceBindingInput): Promise<BoundDevice>;
  /** A new phone, or changed biometrics: asks a manager to approve binding again. */
  requestRebind(input: RequestRebindInput): Promise<RebindRequest>;
  /** A manager approves or declines a rebind. Needs `can.reviewVisits`; step-up `approval`. */
  approveRebind(input: ApproveRebindInput): Promise<RebindRequest>;
}
