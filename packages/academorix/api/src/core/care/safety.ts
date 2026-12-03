import { consoleRolesWith } from "@academorix/iam";
import type {
  AccessLogEntry,
  AccessResource,
  AccessSummaryRow,
  AckStatus,
  AutonomyCapabilities,
  AutonomyPolicy,
  ConcernCategory,
  ConcernSeverity,
  ConsentCenterKind,
  ConsentEntry,
  ConsentState,
  CredentialKind,
  CredentialStatus,
  EmergencyBroadcast,
  EmergencyKind,
  FamilyConsentChannel,
  FamilyConsentDocumentKind,
  FamilyConsentFeature,
  FamilyConsentState,
  Id,
  IncidentDraft,
  IncidentReport,
  Iso,
  IsoDate,
  MedicalAccessDecision,
  MedicalCard,
  MedicalCardScope,
  MedicalReadReason,
  PaperFormRef,
  PickupAuthorisation,
  PickupCode,
  PickupCodeState,
  PickupEvent,
  PickupPolicy,
  PickupPresentation,
  PickupRelationship,
  RatioCheck,
  RatioRule,
  RollCall,
  RtpPlan,
  RtpStage,
  RtpStatus,
  SafeguardingStatus,
  SafeguardingNote,
  SessionStage,
  TimelineStep,
  Weekday,
  AuthorisationState,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/*
 * Guardian safety & compliance — the API surface (`services/academorix/safety`
 * later). Family screens read their own children only; coaches read the
 * sessions they're on duty for; the console reads academy-wide, and the
 * safeguarding case log only for the DSL rota. Tenant, actor and role always
 * come from the session.
 */

/** Console roles that manage safety settings, credentials and broadcasts. */
/** Derived from @academorix/iam (`safety.manage`). */
export const SAFETY_ADMIN_ROLES = consoleRolesWith("safety.manage");

// --- family: pickup ---------------------------------------------------------------------

export interface PickupPersonView extends PickupAuthorisation {
  state: AuthorisationState;
}

export interface PickupCodeView extends PickupCode {
  state: PickupCodeState;
  /** Who it was issued for ("Grandpa Yusuf"), or null for the guardian. */
  forName: string | null;
}

export interface PickupEventView extends PickupEvent {
  verifiedByName: string;
  eventTitle: string | null;
}

export interface PickupOverview {
  athleteId: Id<"athlete">;
  athleteName: string;
  people: readonly PickupPersonView[];
  codes: readonly PickupCodeView[];
  history: readonly PickupEventView[];
  /** The academy's pickup policy (e.g. non-guardians need a code). */
  policy: PickupPolicy;
}

export interface SavePickupPersonInput extends Idempotent {
  athleteId: Id<"athlete">;
  /** Omit to add a new person. */
  id?: string;
  name: string;
  relationship: PickupRelationship;
  phone: string | null;
  photoRef: string | null;
  validFrom: IsoDate;
  validUntil: IsoDate | null;
  days: readonly Weekday[] | null;
}

// --- family: tracker, consents, access log, medical, incidents, emergencies ---------------

export interface SessionRef {
  id: Id<"event">;
  title: string;
  teamName: string;
  startsAt: Iso;
  endsAt: Iso;
  venue: string;
}

export interface SessionTrackerView {
  athleteId: Id<"athlete">;
  athleteName: string;
  /** Today's live or next session; null when nothing is scheduled today. */
  session: SessionRef | null;
  stage: SessionStage | null;
  steps: readonly TimelineStep[];
  /** "Grandpa Yusuf at 17:04" once picked up. */
  pickedUpBy: string | null;
}

export interface FamilySafetyChild {
  athleteId: Id<"athlete">;
  name: string;
  photoUrl: string | null;
  age: number;
  autonomy: AutonomyCapabilities;
  tracker: SessionTrackerView;
  liveCodes: number;
  incidentsAwaitingSignOff: number;
  /** Photo consent — false ⇒ blurred in team media. */
  inTeamPhotos: boolean;
}

export interface FamilySafetyOverview {
  children: readonly FamilySafetyChild[];
  openAlerts: number;
}

export interface ConsentCenterView {
  athleteId: Id<"athlete">;
  athleteName: string;
  current: Record<ConsentCenterKind, ConsentState>;
  /** The kinds the academy asks about (D3), decided by the server; hidden kinds keep their answers. */
  visibleKinds: readonly ConsentCenterKind[];
  history: readonly ConsentEntry[];
  /**
   * R6 (ACA-2584, CTO ruling 28 Nov), the server's answer: `self` when the caller is the adult
   * athlete reading their own Consent Centre, `guardian` otherwise.
   */
  viewer?: "guardian" | "self";
  /**
   * R6: may the caller record a new decision? From 18 the athlete decides every kind, so their
   * guardian reads but may not decide (the server refuses it). Absent: yes (an older server).
   */
  canDecide?: boolean;
}

export interface AccessLogView {
  athleteId: Id<"athlete">;
  athleteName: string;
  entries: readonly AccessLogEntry[];
  summary: readonly AccessSummaryRow[];
}

export interface MedicalCardView {
  athleteId: Id<"athlete">;
  athleteName: string;
  access: MedicalAccessDecision;
  /** Null when access is denied — the card never leaves the server then. */
  card: MedicalCard | null;
  /**
   * D6 (ACA-2107): "emergency" = conditions, medication and blood type are held back (no Medical
   * sharing consent), not empty. Show that, never "none recorded".
   */
  cardScope: MedicalCardScope;
  /** Guardian may edit. */
  canEdit: boolean;
  /** True when the caller may read the card and nobody has saved one yet (the card is then all empty). */
  empty?: boolean;
  /**
   * ACA-3500 / ACA-3960: the listed reason this read logged for a medical staff reader (what the
   * family sees in Who viewed); null for any other read.
   */
  readReason: MedicalReadReason | null;
}

/** A child whose guardian is asked to enter or confirm the medical card (J3). No card value. */
export interface MedicalCardPrompt {
  athleteId: Id<"athlete">;
  athleteName: string;
  /** `first` = never asked; `reminder` = put off earlier and now due again. */
  reason: "first" | "reminder";
}

export interface RtpView extends RtpPlan {
  status: RtpStatus;
}

export interface IncidentView extends IncidentReport {
  athleteName: string;
  eventTitle: string | null;
  rtp: RtpView | null;
  /** The signed-in user may sign off (a guardian, while awaiting). */
  canSignOff: boolean;
  /** Photos / scans on the report; read each with `incidentAttachmentUrl`. */
  attachmentFileIds: readonly string[];
}

export interface EmergencyAlertView {
  id: string;
  kind: EmergencyKind;
  title: string;
  message: string;
  sentAt: Iso;
  sentByName: string;
  closedAt: Iso | null;
  athleteNames: readonly string[];
  myAck: { at: Iso; status: AckStatus } | null;
}

// --- coach ------------------------------------------------------------------------------

export interface SafetyRosterRow {
  athleteId: Id<"athlete">;
  name: string;
  photoUrl: string | null;
  stage: SessionStage | null;
  pickedUpBy: string | null;
  /** A flag only — the detail is on the time-gated medical card. */
  hasMedicalAlert: boolean;
  /** Blur in photos when false. */
  mediaConsent: boolean;
  declined: boolean;
  /**
   * Who may collect this athlete, for "pick from the list" at the gate. Names and state only —
   * never phone numbers or codes (those stay with the guardians).
   */
  pickupList: readonly SafetyPickupOption[];
}

export interface SafetyPickupOption {
  authorisationId: string;
  name: string;
  relationship: PickupRelationship;
  isGuardian: boolean;
  photoRef: string | null;
  state: AuthorisationState;
}

export interface SessionStaffRow {
  staffId: Id<"staff">;
  name: string;
  verified: boolean;
  blockedReason: string | null;
}

export interface SessionSafetyView {
  session: SessionRef;
  ratio: RatioCheck;
  staff: readonly SessionStaffRow[];
  roster: readonly SafetyRosterRow[];
  /** The medical window for this session (coach basis). */
  medical: MedicalAccessDecision;
  canStart: boolean;
  started: boolean;
  activeAlerts: readonly EmergencyAlertView[];
}

export interface VerifyPickupInput extends Idempotent {
  eventId: Id<"event">;
  /** Required for `person` and `unknown`; found from the code otherwise. */
  athleteId?: Id<"athlete">;
  presented: PickupPresentation;
}

export interface VerifyPickupResult {
  outcome: "released" | "blocked";
  reason: string;
  /**
   * ACA-2769: the catalogue code of a reason the apps translate (`error.code.<reasonCode>`, such
   * as "code no longer valid"); null = show `reason` as it is. Optional for older servers.
   */
  reasonCode?: string | null;
  athleteId: Id<"athlete"> | null;
  athleteName: string | null;
  collector: { name: string; relationship: PickupRelationship; photoRef: string | null } | null;
  pickupEvent: PickupEventView | null;
  /** True when the lead and guardians were alerted. */
  alerted: boolean;
}

export interface ConcernReceipt {
  reference: string;
  routedTo: string;
  /** The academy has nobody on the safeguarding lead rota: no one can read this case yet. */
  noLead: boolean;
  /** With `noLead`: the academy's owners and admins were told (no detail). */
  ownerTold: boolean;
}

// --- console ----------------------------------------------------------------------------

export interface SafeguardingCaseRow {
  id: string;
  reference: string;
  /** Null: a community report on an item with no tagged athlete. */
  athleteId: Id<"athlete"> | null;
  athleteName: string;
  category: ConcernCategory;
  severity: ConcernSeverity;
  status: SafeguardingStatus;
  raisedByName: string;
  raisedAt: Iso;
  assignedToName: string | null;
  triageDueAt: Iso;
  overdue: boolean;
}

export interface SafeguardingCaseDetail extends SafeguardingCaseRow {
  summary: string;
  notes: readonly SafeguardingNote[];
  readers: readonly { userId: Id<"user">; name: string }[];
  allowedTransitions: readonly SafeguardingStatus[];
  /** Evidence files, sealed to the case's readers; read each with `caseEvidenceUrl`. */
  evidenceFileIds: readonly string[];
  /**
   * A case from the academy community: who reported it. Only the safeguarding lead rota receives
   * it, and each read is audited (CD-26). Absent for anyone else; null when the account is gone.
   */
  reportedByName?: string | null;
}

export interface SafeguardingQueue {
  queue: readonly SafeguardingCaseRow[];
  closed: readonly SafeguardingCaseRow[];
  dslNames: readonly string[];
  /**
   * Hours to triage by severity that apply to this academy: the platform standard
   * (`TRIAGE_SLA_HOURS` unless an operator shortened it) or the academy's own, shorter, value.
   */
  triageHours: Readonly<Record<"immediate_risk" | "high" | "medium" | "low", number>>;
}

export interface CredentialCell {
  kind: CredentialKind;
  status: CredentialStatus;
  expiresOn: IsoDate | null;
  issuer: string | null;
  referenceLast4: string | null;
}

export interface CredentialRow {
  staffId: Id<"staff">;
  name: string;
  title: string;
  verified: boolean;
  assignmentBlocked: string | null;
  credentials: readonly CredentialCell[];
  teams: readonly string[];
}

export interface CredentialBoard {
  rows: readonly CredentialRow[];
  counts: { verified: number; expiring: number; blocked: number };
  kinds: readonly CredentialKind[];
  /**
   * The server's answer (ACA-3192 wave f6), never worked out on the client: `academy` (a root
   * reader, every staff member, no line), `node` (a reader above teams: "Showing staff of your
   * {level} teams") or `team` (a reader on teams only: "Showing staff of your teams").
   */
  scope: CredentialBoardScope;
  /** For `node`: the reader's own granted node whose level the line names; null otherwise. */
  scopePath: string | null;
}

/** The level a credential board reader is narrowed at (ACA-3192 wave f6). */
export type CredentialBoardScope = "academy" | "node" | "team";

export interface SafetySettings {
  ratioRules: readonly RatioRule[];
  pickupPolicy: PickupPolicy;
  autonomy: readonly AutonomyPolicy[];
  /** Candidates for the pickup lead. */
  leadOptions: readonly { userId: Id<"user">; name: string }[];
  dslNames: readonly string[];
  /** Today's sessions under the current ratio rules. */
  ratioPreview: readonly { session: SessionRef; ratio: RatioCheck }[];
}

export interface ConsentReportRow {
  athleteId: Id<"athlete">;
  athleteName: string;
  teamName: string | null;
  current: Record<ConsentCenterKind, ConsentState>;
}

export interface ConsentReport {
  /** The kinds the academy asks about (D3), decided by the server. */
  visibleKinds: readonly ConsentCenterKind[];
  rows: readonly ConsentReportRow[];
  /**
   * Coverage per kind (ACA-2584): `granted` is the person's own yes in force; `paper` a paper form
   * on file; `paperLegacy` a migrated staff-recorded yes with no form. Never add them together.
   */
  totals: Record<
    ConsentCenterKind,
    { granted: number; paper: number; paperLegacy: number; total: number }
  >;
}

/**
 * ACA-2584 (CTO ruling, FIG-88): what staff put on file from a guardian's signed paper form. It is
 * never the guardian's consent: the answer reads "Paper form on file" until the guardian confirms
 * or withdraws it in the family app.
 */
export interface PaperFormRecorded {
  athleteId: Id<"athlete">;
  kind: ConsentCenterKind;
  paperForm: PaperFormRef;
  current: Record<ConsentCenterKind, ConsentState>;
}

/** The staff input: the scan, the academy's consent form version signed, and the attestation. */
export interface RecordPaperFormInput extends Idempotent {
  athleteId: Id<"athlete">;
  /** photo | medical_sharing | emergency_treatment | transport (`PAPER_FORM_KINDS`). */
  kind: ConsentCenterKind;
  /** The caller's own `consent_paper_form` upload. */
  fileId: Id<"file">;
  /** A documents template of kind `consent`, and the version the guardian signed. */
  formTemplateId: Id<"documentTemplate">;
  formVersion: number;
  /** The staff attestation was ticked … */
  attest: boolean;
  /** … against `PAPER_FORM_ATTESTATION_VERSION`. */
  attestationVersion: string;
}

/** A family consent given: when, against which version, and where (mobile app or console). */
export interface FamilyConsentGiven {
  at: Iso;
  version: string;
  channel: FamilyConsentChannel | null;
}

/**
 * The caller's first-use family consent (owner decision of 27 Nov 2026, FIG-88). `blocking` is the
 * server's answer the apps follow (AGENTS rule 5): while it is true the guardian's app shows the
 * consent step before anything else. Ids and versions only: never the consent text, never a name.
 * `children[].unlocked` says whether video analysis, Academorix AI and wearables may process that
 * child's data; `pending` whether the caller still has to answer for the child. `canRecord` is
 * false while the academy is read-only (an answer cannot be recorded; the features stay off).
 */
export interface FamilyConsentStatus {
  version: string;
  state: FamilyConsentState;
  blocking: boolean;
  canRecord: boolean;
  given: FamilyConsentGiven | null;
  documents: readonly { kind: FamilyConsentDocumentKind; version: string; path: string }[];
  locations: {
    storage: { provider: string; region: string; place: string };
    ai: readonly string[];
    video: readonly string[];
  };
  features: readonly FamilyConsentFeature[];
  children: readonly { athleteId: Id<"athlete">; unlocked: boolean; pending: boolean }[];
}

/** One family (a guardian) in the console's read-only family consent report. */
export interface FamilyConsentReportRow {
  guardianUserId: Id<"user">;
  guardianName: string;
  state: Exclude<FamilyConsentState, "not_needed">;
  given: FamilyConsentGiven | null;
  children: readonly { athleteId: Id<"athlete">; athleteName: string; unlocked: boolean }[];
}

export interface FamilyConsentReport {
  version: string;
  rows: readonly FamilyConsentReportRow[];
  totals: { given: number; askAgain: number; required: number; total: number };
}

export interface AccessLogQuery {
  athleteId?: Id<"athlete">;
  actorUserId?: Id<"user">;
  resource?: AccessResource;
}

export interface PickupEventsQuery {
  from?: string;
  to?: string;
  scopePath?: string;
  athleteId?: string;
  cursor?: string;
  limit?: number;
}

export interface AdminAccessLogRow extends AccessLogEntry {
  athleteName: string;
}

export interface SafetyAthleteName {
  athleteId: Id<"athlete">;
  firstName: string;
  lastInitial: string;
  teamName: string | null;
}

export interface EmergencyCandidate {
  session: SessionRef;
  recipients: number;
}

export interface EmergencyBroadcastView extends EmergencyBroadcast {
  rollCall: RollCall;
  sessions: readonly SessionRef[];
  /**
   * When the first recipients were handed off (live for coaches and families from then on);
   * null = "Not sent" (nobody was told: Send again or Discard).
   */
  notifiedAt: Iso | null;
  /** Recipients handed off so far, of `recipients.length` ("Sending: n of N"). */
  handedOff: number;
  /** Every recipient was handed off ("Sent"). */
  handoffCompletedAt: Iso | null;
  /** The send (or Send again) asked for the hand-off: with `notifiedAt` null and no give-up, "Sending to N". */
  handoffRequestedAt: Iso | null;
  /** The sweeper gave up on the hand-off and on-call was paged: "not sent to everyone", offer Send again. */
  handoffGaveUpAt: Iso | null;
  /** Staff discarded the alert before anyone was told (closed, never went out). */
  discardedAt: Iso | null;
  /** Sessions the "cancel sessions" step cancelled (0 when none were asked or none could be). */
  sessionsCancelled: number;
  /** Sessions it was asked to cancel but left as they were, with the reason. */
  notCancelled: readonly SessionNotCancelled[];
  /** On a send / Send again answer: false when the rest couldn't be queued ("Send to the rest"). */
  restQueued?: boolean;
  /** Cancel step has no result yet: offer "Cancel the sessions", disabled while cancelRunning. */
  cancelPending: boolean;
  /** The cancel step has no result yet and another run still holds its five-minute lease. */
  cancelRunning: boolean;
}

/**
 * A session the alert asked to cancel that stayed as it was (only on `sendEmergencyBroadcast`'s
 * answer). The alert itself was sent first. `academy_read_only`: nothing is cancelled while the
 * academy is read-only (cancelling is a bulk schedule act, not a safety act); `cancel_failed`:
 * scheduling's answer, or a generic line, is `message`.
 */
export interface SessionNotCancelled {
  eventId: Id<"event">;
  reason: "academy_read_only" | "academy_suspended" | "cancel_failed";
  message: string;
}

/** `sendEmergencyBroadcast` / "Send again": the broadcast as it stands now. */
export type SentEmergencyBroadcastView = EmergencyBroadcastView;

export interface SendEmergencyInput extends Idempotent {
  kind: EmergencyKind;
  title: string;
  message: string;
  eventIds: readonly Id<"event">[];
  /** Also cancel the sessions with the title as the reason. */
  cancelSessions: boolean;
}

export interface SafetyApi {
  // family
  familySafety(): Promise<FamilySafetyOverview>;
  pickupOverview(athleteId: Id<"athlete">): Promise<PickupOverview>;
  savePickupPerson(input: SavePickupPersonInput): Promise<PickupPersonView>;
  revokePickupPerson(input: Idempotent & { id: string }): Promise<PickupPersonView>;
  issuePickupCode(
    input: Idempotent & { athleteId: Id<"athlete">; authorisationId: string | null },
  ): Promise<PickupCodeView>;
  cancelPickupCode(input: Idempotent & { code: string }): Promise<PickupCodeView>;
  sessionTracker(athleteId: Id<"athlete">): Promise<SessionTrackerView>;
  consentCenter(athleteId: Id<"athlete">): Promise<ConsentCenterView>;
  setConsent(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      kind: ConsentCenterKind;
      granted: boolean;
      note?: string | null;
      /**
       * The wording version the app showed (`consentTextVersion(kind)` from the build's own copy).
       * A yes is refused with `safety_consent_wording_changed` when the server's wording has moved
       * on, so a yes is never recorded against words the person did not read (row 7.8, MB-3).
       */
      shownTextVersion?: string | null;
    },
  ): Promise<ConsentCenterView>;
  /**
   * A 5-minute link to a paper form's scan (ACA-2584): the child's guardians, or staff who may put
   * paper forms on file for the child. Anyone else, or a legacy record with no scan: not_found.
   */
  paperFormFileUrl(input: {
    athleteId: Id<"athlete">;
    paperFormId: string;
  }): Promise<{ url: string; expiresAt: string }>;
  accessLog(athleteId: Id<"athlete">): Promise<AccessLogView>;
  /**
   * The caller's first-use family consent (owner decision of 27 Nov 2026): whether the app must
   * show the consent step first (`blocking`), the version to show, the documents to link and, per
   * child, whether video analysis, Academorix AI and wearables may run. `not_needed` for a caller
   * with no child under 18 here.
   */
  familyConsentStatus(): Promise<FamilyConsentStatus>;
  /**
   * Gives the consent for every child under 18 the caller is a guardian of here. `version` is the
   * version the app showed: when it has moved on the answer is refused
   * (`safety_family_consent_version_changed`) and nothing is recorded, so the app reloads.
   * Refused in a support session (`safety_consent_not_in_support_session`): the guardian's own act.
   */
  giveFamilyConsent(
    input: Idempotent & { version: string; channel: FamilyConsentChannel },
  ): Promise<FamilyConsentStatus>;
  /**
   * Withdraws it: the gated features stop for the caller's children and the step shows again.
   * Refused in a support session (`safety_consent_not_in_support_session`), like giving it.
   */
  withdrawFamilyConsent(
    input: Idempotent & { channel: FamilyConsentChannel },
  ): Promise<FamilyConsentStatus>;
  /**
   * Coaches pass the session; every read is access-logged. Medical staff reading someone else's
   * child pick a listed reason (`reasonCode`, ACA-3500 / ACA-3960): with `care.medicalReadReason`
   * on (or unreadable) a read without one is refused `medical_read_reason_required`.
   */
  medicalCard(
    athleteId: Id<"athlete">,
    query?: { eventId?: Id<"event">; reason?: string; reasonCode?: MedicalReadReason },
  ): Promise<MedicalCardView>;
  /**
   * Replaces the card. `expectedVersion` is the `MedicalCard.version` the form loaded (0 for a
   * card never saved): if anyone saved since, the answer is `aborted` and nothing is replaced,
   * so a second editor can't drop an allergy or a medication the first one added.
   */
  updateMedicalCard(
    input: Idempotent &
      Pick<
        MedicalCard,
        "athleteId" | "allergies" | "conditions" | "medications" | "emergencyContacts" | "bloodType"
      > & { expectedVersion: number },
  ): Promise<MedicalCardView>;
  /**
   * The first-sign-in prompt (J3): children of this guardian whose medical card has not been
   * entered or confirmed. Carries no card value; empty for anyone who is not a guardian.
   */
  medicalCardPrompts(): Promise<{ prompts: readonly MedicalCardPrompt[] }>;
  /** "Later": dismiss the prompt for one child; the server brings it back after a week. */
  postponeMedicalCardPrompt(
    input: Idempotent & { athleteId: Id<"athlete"> },
  ): Promise<{ remindAt: string }>;
  incidents(query?: { athleteId?: Id<"athlete"> }): Promise<readonly IncidentView[]>;
  incident(id: string): Promise<IncidentView>;
  signOffIncident(
    input: Idempotent & { incidentId: string; agreed: boolean; comment: string | null },
  ): Promise<IncidentView>;
  myEmergencyAlerts(): Promise<readonly EmergencyAlertView[]>;
  acknowledgeEmergency(
    input: Idempotent & { broadcastId: string; status: AckStatus; note?: string | null },
  ): Promise<EmergencyAlertView>;

  // coach
  sessionSafety(eventId: Id<"event">): Promise<SessionSafetyView>;
  /**
   * A child's display name for a safety screen opened for one child (concern, incident): first
   * name, last initial, team. The child's on-duty coach, the DSL rota or a guardian only.
   */
  safetyAthleteName(athleteId: Id<"athlete">): Promise<SafetyAthleteName>;
  /** A pickup person's photo for the gate: a 5-minute signed URL, inside the duty window only. */
  pickupPersonPhoto(input: {
    eventId: Id<"event">;
    authorisationId: string;
  }): Promise<{ url: string; expiresAt: string }>;
  advanceSession(
    input: Idempotent & {
      eventId: Id<"event">;
      athleteIds: readonly Id<"athlete">[];
      stage: Exclude<SessionStage, "picked_up">;
    },
  ): Promise<SessionSafetyView>;
  verifyPickup(input: VerifyPickupInput): Promise<VerifyPickupResult>;
  /** `attachmentFileIds`: `incident_attachment` uploads by the reporter (up to 5). */
  reportIncident(
    input: Idempotent & IncidentDraft & { attachmentFileIds?: readonly string[] },
  ): Promise<IncidentView>;
  /** A photo / scan on an incident report as a 5-minute signed URL (whoever may open the report). */
  incidentAttachmentUrl(input: {
    incidentId: string;
    fileId: string;
  }): Promise<{ url: string; expiresAt: string }>;
  /**
   * Moves the return-to-play plan one stage on. `fromStage` is the stage the caller confirmed from
   * (`rtp.status.current`); when the plan has moved since, the server refuses with `aborted`
   * (`safety_rtp_already_moved`, the stage it is at now in the `rtpStage` detail): reload.
   */
  advanceRtp(
    input: Idempotent & { incidentId: string; fromStage?: RtpStage },
  ): Promise<IncidentView>;
  raiseConcern(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      category: ConcernCategory;
      severity: ConcernSeverity;
      summary: string;
      /** `safeguarding_evidence` uploads by the raiser (up to 5); sealed once sent. */
      evidenceFileIds?: readonly string[];
    },
  ): Promise<ConcernReceipt>;
  /** Coaches: broadcasts covering their sessions; console: any. */
  emergencyBroadcast(id: string): Promise<EmergencyBroadcastView>;

  // console
  safeguardingCases(): Promise<SafeguardingQueue>;
  safeguardingCase(id: string): Promise<SafeguardingCaseDetail>;
  updateSafeguardingCase(
    input: Idempotent & {
      caseId: string;
      status?: SafeguardingStatus;
      note: string;
      assignTo?: Id<"user"> | null;
      addReader?: Id<"user">;
      /** More `safeguarding_evidence` uploads by the caller (up to 5 a time). */
      addEvidence?: readonly string[];
    },
  ): Promise<SafeguardingCaseDetail>;
  /** One evidence file as a 5-minute signed URL, for the case's readers (each read logged). */
  caseEvidenceUrl(input: {
    caseId: string;
    fileId: string;
  }): Promise<{ url: string; expiresAt: string }>;
  credentialBoard(): Promise<CredentialBoard>;
  saveCredential(
    input: Idempotent & {
      staffId: Id<"staff">;
      kind: CredentialKind;
      issuer: string;
      referenceLast4: string | null;
      issuedOn: IsoDate;
      expiresOn: IsoDate;
    },
  ): Promise<CredentialRow>;
  safetySettings(): Promise<SafetySettings>;
  saveRatioRules(input: Idempotent & { rules: readonly RatioRule[] }): Promise<SafetySettings>;
  savePickupPolicy(input: Idempotent & { policy: PickupPolicy }): Promise<SafetySettings>;
  saveAutonomyPolicy(input: Idempotent & { policy: AutonomyPolicy }): Promise<SafetySettings>;
  adminPickupEvents(q?: PickupEventsQuery): Promise<{
    events: readonly (PickupEventView & { athleteName: string })[];
    nextCursor: string | null;
  }>;
  consentReport(): Promise<ConsentReport>;
  /** Every family's first-use consent, read-only, with the consent report's permission. */
  familyConsentReport(): Promise<FamilyConsentReport>;
  /**
   * ACA-2584: put a guardian's signed paper form on file (`guardians.manage` at the child's node;
   * anyone else gets not_found). Photo, medical sharing, emergency treatment and transport only;
   * every other kind answers `safety_consent_kind_not_on_paper`, and a kind the guardian already
   * said yes to in the app answers `safety_consent_decided_by_guardian`. After a guardian's own no
   * (CTO rules R1/R2) the form is stored as received, waiting for the guardian to confirm
   * (`current[kind].pendingPaper`): the no stands until that guardian confirms it in the app.
   */
  recordPaperConsentForm(input: RecordPaperFormInput): Promise<PaperFormRecorded>;

  adminAccessLog(query?: AccessLogQuery): Promise<readonly AdminAccessLogRow[]>;
  adminIncidents(): Promise<readonly IncidentView[]>;
  /** The server's answer to "may this caller report an incident" (attendance.take on a team). */
  adminIncidentReporting(): Promise<{ readonly canReport: boolean }>;
  recordRtpClearance(
    input: Idempotent & { incidentId: string; clinician: string; reference: string },
  ): Promise<IncidentView>;
  emergencyCandidates(): Promise<readonly EmergencyCandidate[]>;
  emergencyBroadcasts(): Promise<readonly EmergencyBroadcastView[]>;
  sendEmergencyBroadcast(input: SendEmergencyInput): Promise<SentEmergencyBroadcastView>;
  /**
   * Close an alert. Refused (`safety_emergency_close_unconfirmed_undelivered`) while anyone the
   * alert could not reach is unconfirmed: confirm them first with `confirmEmergencyReached`.
   */
  closeEmergencyBroadcast(input: Idempotent & { id: string }): Promise<EmergencyBroadcastView>;
  /**
   * Staff reached these "not delivered" recipients another way (ACA-2251): records it as their
   * acknowledgement (status "reached", by the caller), so the alert can be closed.
   */
  confirmEmergencyReached(
    input: Idempotent & { id: string; userIds: readonly string[] },
  ): Promise<EmergencyBroadcastView>;
  /** "Send again" an alert that was stored but not sent (the stored recipients, once each). */
  resendEmergencyBroadcast(input: Idempotent & { id: string }): Promise<SentEmergencyBroadcastView>;
  /** "Discard" an alert that was never sent (closed, kept for the record). */
  discardEmergencyBroadcast(input: Idempotent & { id: string }): Promise<EmergencyBroadcastView>;
}
