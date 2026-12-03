/*
 * safety's wire types — field for field with `@academorix/api`'s safety contract, widened to
 * plain strings / arrays (Encore parses these). `platform/service-kit/__tests__/contracts.test.ts` checks the fit.
 */

export interface SessionRefWire {
  id: string;
  title: string;
  teamName: string;
  startsAt: string;
  endsAt: string;
  venue: string;
}

export interface TimelineStepWire {
  stage: string;
  label: string;
  state: string;
  at: string | null;
  note: string | null;
}

export interface SessionTrackerWire {
  athleteId: string;
  athleteName: string;
  session: SessionRefWire | null;
  stage: string | null;
  steps: TimelineStepWire[];
  pickedUpBy: string | null;
}

export interface AutonomyCapabilitiesWire {
  level: string;
  ownLogin: boolean;
  seeOwnProgress: boolean;
  selfRsvp: boolean;
}

export interface FamilySafetyChildWire {
  athleteId: string;
  name: string;
  photoUrl: string | null;
  age: number;
  autonomy: AutonomyCapabilitiesWire;
  tracker: SessionTrackerWire;
  liveCodes: number;
  incidentsAwaitingSignOff: number;
  inTeamPhotos: boolean;
}

export interface FamilySafetyWire {
  children: FamilySafetyChildWire[];
  openAlerts: number;
}

export interface PickupPersonWire {
  id: string;
  athleteId: string;
  name: string;
  relationship: string;
  phone: string | null;
  photoRef: string | null;
  isGuardian: boolean;
  validFrom: string;
  validUntil: string | null;
  days: number[] | null;
  addedBy: string;
  addedAt: string;
  revokedAt: string | null;
  /** ACA-2769: suspended because the guardian who added them lost their link; null = not. */
  suspendedAt?: string | null;
  state: string;
}

export interface PickupCodeWire {
  /** The 6 digits on the issuing response only; afterwards a mask ("••••42"). */
  code: string;
  /** The code's id — used to cancel it (the digits are never stored). */
  codeId?: string;
  athleteId: string;
  authorisationId: string | null;
  issuedBy: string;
  issuedAt: string;
  expiresAt: string;
  usedAt: string | null;
  cancelledAt: string | null;
  state: string;
  forName: string | null;
}

export interface PickupEventWire {
  id: string;
  athleteId: string;
  eventId: string | null;
  outcome: string;
  method: string;
  collectorName: string;
  authorisationId: string | null;
  code: string | null;
  verifiedBy: string;
  at: string;
  reason: string;
  verifiedByName: string;
  eventTitle: string | null;
}

export interface PickupPolicyWire {
  requireCodeForNonGuardians: boolean;
  codeTtlMinutes: number;
  alertUserId: string | null;
}

export interface PickupOverviewWire {
  athleteId: string;
  athleteName: string;
  people: PickupPersonWire[];
  codes: PickupCodeWire[];
  history: PickupEventWire[];
  policy: PickupPolicyWire;
}

export interface ConsentStateWire {
  granted: boolean;
  at: string | null;
  byName: string | null;
  /** The wording version the latest decision was given against (null: none recorded). */
  textVersion?: string | null;
  /**
   * ACA-2125: the latest decision is a yes to an older wording (ai, video_analysis,
   * skills_challenges, community_video). The feature is paused for the athlete until it is answered again; the app
   * asks again. Nothing is deleted. ACA-1883: also a photo yes with no wording version while the
   * academy asks it again (`consent.photo.reaskUnversioned`).
   */
  askAgain?: boolean;
  /**
   * ACA-1883: a photo yes with no wording version that is asked again still counts until this
   * time, then counts as no until it is answered again. R4 (ACA-2584, CTO ruling 28 Nov): also an
   * unattributed legacy tick of any kind but emergency treatment and medical sharing (R6),
   * whatever the re-ask setting. Absent otherwise.
   */
  graceUntil?: string | null;
  /**
   * ACA-2584 (CTO ruling, FIG-88): who stands behind the latest decision. person (the guardian,
   * or an adult athlete for their own kinds) | paper (staff attested the guardian's signed paper
   * form: "Paper form on file") | paper_legacy (a decision staff recorded before the ruling,
   * migrated with no form attached). The guardian may confirm a paper one or withdraw it.
   */
  basis?: "person" | "paper" | "paper_legacy";
  /** The paper form behind a paper / paper_legacy decision; null otherwise. */
  paperForm?: PaperFormRefWire | null;
  /**
   * R2 (ACA-2584): a signed paper form received after a guardian's own "no" that still stands:
   * "received, waiting for the guardian to confirm". Not a yes; the guardian's confirmation in the
   * app makes it their own. null when there is none.
   */
  pendingPaper?: PaperFormRefWire | null;
  /**
   * The latest decision time on record for the kind (set-aside ones included); consumers that keep
   * the answer order by it, never by `at`. null when nothing is on record.
   */
  decisionsThrough?: string | null;
  /**
   * R6 (ACA-2584, CTO ruling 28 Nov): the athlete is 18 or over and has not answered this kind
   * themself yet. A guardian's answer from their childhood still stands until they do; nobody else
   * may decide it now, and the athlete's own Consent Centre asks them.
   */
  adultToAnswer?: boolean;
  /**
   * CTO ruling (1) (ACA-2584 r8): legacy records of this kind made on or after the athlete's 18th
   * birthday by a guardian or staff, kept in the history and not counted. Absent when none.
   */
  notCountedAfterAdult?: number;
}

/** A paper form on file, as every reader sees it: ids, version, who attested and when. */
export interface PaperFormRefWire {
  id: string;
  source: "upload" | "legacy_people_link" | "legacy_guest";
  formTemplateId: string | null;
  formVersion: number | null;
  /** A scan is attached (signed per read: `paperFormFileUrl`); a legacy record has none. */
  hasFile: boolean;
  attestedByName: string;
  attestedAt: string;
  /**
   * R4 (ACA-2584): a migrated tick nobody's name was recorded with: "Recorded by the academy, not
   * confirmed", never counted in coverage. For every kind but emergency treatment and medical
   * sharing (R6) it counts only through its grace (`graceUntil` on the state), then as not given
   * until a guardian confirms.
   */
  unattributed?: boolean;
  /** When the record was put on file in the Consent Centre (a migrated tick: its hand-over). */
  filedAt?: string;
}

export interface ConsentSetWire {
  photo: ConsentStateWire;
  video: ConsentStateWire;
  medical_sharing: ConsentStateWire;
  /** ACA-2584: emergency medical treatment (moved here from people's link consents). */
  emergency_treatment: ConsentStateWire;
  /** ACA-2584: transport to fixtures (moved here from people's link consents). */
  transport: ConsentStateWire;
  data_sharing: ConsentStateWire;
  marketing: ConsentStateWire;
  /** C9: may this athlete's data be sent to Academorix AI (opt-in). */
  ai: ConsentStateWire;
  /** Phase 5a (ADR 0041): may this athlete be identified in match video and measured (opt-in). */
  video_analysis: ConsentStateWire;
  /** Skills challenges: may this athlete's first name show on team leaderboards (opt-in). */
  leaderboard_name: ConsentStateWire;
  /** Skills challenges: may this athlete film attempts at home, be scored and ranked (opt-in). */
  skills_challenges: ConsentStateWire;
  /**
   * ACA-3163 (CTO ruling 2 Dec, FIG-88): may this athlete appear in community live, clips and
   * replays shown to the academy's members (opt-in, its own wording version; the coaching `video`
   * answer never stands in for it).
   */
  community_video: ConsentStateWire;
}

export interface ConsentEntryWire {
  id: string;
  athleteId: string;
  kind: string;
  granted: boolean;
  by: string;
  byName: string;
  at: string;
  note: string | null;
  /** The wording version the decision was given against (A9); null if unversioned or older. */
  textVersion: string | null;
  /** ACA-2584: who stands behind the decision (see `ConsentStateWire.basis`). */
  basis?: "person" | "paper" | "paper_legacy";
  paperForm?: PaperFormRefWire | null;
  /**
   * ACA-2584 (CTO ruling, 28 Nov): from 18 the athlete's own decision supersedes a guardian's
   * decision from their childhood for that kind; on the athlete's first own decision, the id of the
   * guardian's decision it superseded. Ids only; null or absent otherwise.
   */
  supersedes?: string | null;
  /** R6: the athlete themself made this decision (their own account, from 18). */
  byAthlete?: boolean;
  /**
   * CTO ruling (1) (ACA-2584 r8): a legacy record brought over from people dated on or after the
   * athlete's 18th birthday, by a guardian (`basis: person`) or staff (otherwise). Shown in the
   * history as "Recorded after 18, not counted"; never counted. Absent = counted as usual.
   */
  recordedAfterAdult?: boolean;
}

export interface ConsentCenterWire {
  athleteId: string;
  athleteName: string;
  current: ConsentSetWire;
  /**
   * The kinds the academy asks about (D3): only those whose feature is on for it, decided by the
   * server. A hidden kind keeps its stored answer in `current`; the history lists shown kinds.
   */
  visibleKinds: string[];
  history: ConsentEntryWire[];
  /**
   * R6 (ACA-2584, CTO ruling 28 Nov), the server's answer for the caller: `self` when the caller is
   * the adult athlete reading their own, `guardian` otherwise.
   */
  viewer?: "guardian" | "self";
  /**
   * R6: may the caller record a new decision here? A guardian of an athlete who is 18 or over may
   * not (on any kind): the athlete decides. The adult athlete, and a child's guardian, may.
   */
  canDecide?: boolean;
}

export interface AccessLogEntryWire {
  id: string;
  athleteId: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  resource: string;
  action: string;
  at: string;
  reason: string;
  eventId: string | null;
}

export interface AccessSummaryRowWire {
  actorUserId: string;
  actorName: string;
  actorRole: string;
  count: number;
  lastAt: string;
  resources: string[];
}

export interface AccessLogWire {
  athleteId: string;
  athleteName: string;
  entries: AccessLogEntryWire[];
  summary: AccessSummaryRowWire[];
}

export interface AdminAccessLogRowWire extends AccessLogEntryWire {
  athleteName: string;
}

export interface RtpStageDoneWire {
  stage: string;
  at: string;
  by: string;
}

export interface RtpWire {
  incidentId: string;
  athleteId: string;
  startedAt: string;
  completed: RtpStageDoneWire[];
  medicalClearance: { by: string; at: string; reference: string } | null;
  status: {
    current: string;
    index: number;
    canAdvance: boolean;
    blockedReason: string | null;
    cleared: boolean;
    nextEligibleAt: string;
    /** The stage the next advance moves to; null when it is the last advance or the plan is done. */
    nextStage: string | null;
    /** The next advance completes the protocol and clears the athlete to play. */
    clearsOnAdvance: boolean;
  };
}

export interface IncidentWire {
  id: string;
  athleteId: string;
  eventId: string | null;
  kind: string;
  occurredAt: string;
  location: string;
  bodyPart: string | null;
  description: string;
  firstAidGiven: string;
  suspectedConcussion: boolean;
  outcome: string;
  reportedBy: string;
  reportedByName: string;
  reportedAt: string;
  status: string;
  signOff: {
    by: string;
    byName: string;
    at: string;
    agreed: boolean;
    comment: string | null;
  } | null;
  athleteName: string;
  eventTitle: string | null;
  rtp: RtpWire | null;
  canSignOff: boolean;
  /** Photos / scans on the report; each is read through `incidentAttachmentUrl`. */
  attachmentFileIds: string[];
}

export interface EmergencyAlertWire {
  id: string;
  kind: string;
  title: string;
  message: string;
  sentAt: string;
  sentByName: string;
  closedAt: string | null;
  athleteNames: string[];
  myAck: { at: string; status: string } | null;
}

export interface RatioRuleWire {
  id: string;
  label: string;
  underAge: number | null;
  athletesPerStaff: number;
  minStaff: number;
}

export interface RatioCheckWire {
  ok: boolean;
  blocksStart: boolean;
  rule: RatioRuleWire | null;
  staffCount: number;
  athleteCount: number;
  requiredStaff: number;
  shortBy: number;
  ratioLabel: string;
  message: string;
}

export interface MedicalAccessWire {
  allowed: boolean;
  basis: string;
  reason: string;
  eventId: string | null;
  window: { opensAt: string; closesAt: string } | null;
}

export interface SafetyPickupOptionWire {
  authorisationId: string;
  name: string;
  relationship: string;
  isGuardian: boolean;
  photoRef: string | null;
  state: string;
}

export interface SafetyRosterRowWire {
  athleteId: string;
  name: string;
  photoUrl: string | null;
  stage: string | null;
  pickedUpBy: string | null;
  hasMedicalAlert: boolean;
  /** The only arrival is one typed in at the check-in station; no member of staff has seen the child. */
  notSeenByStaff?: boolean;
  mediaConsent: boolean;
  declined: boolean;
  pickupList: SafetyPickupOptionWire[];
}

export interface SessionStaffRowWire {
  staffId: string;
  name: string;
  verified: boolean;
  blockedReason: string | null;
}

export interface SessionSafetyWire {
  session: SessionRefWire;
  ratio: RatioCheckWire;
  staff: SessionStaffRowWire[];
  roster: SafetyRosterRowWire[];
  medical: MedicalAccessWire;
  canStart: boolean;
  started: boolean;
  activeAlerts: EmergencyAlertWire[];
}

export interface VerifyPickupResultWire {
  outcome: string;
  reason: string;
  /**
   * The catalogue code for a reason the apps translate (`error.code.<reasonCode>`), or null to
   * show `reason` as it is (ACA-2769: "code no longer valid", "can't be checked right now").
   */
  reasonCode?: string | null;
  athleteId: string | null;
  athleteName: string | null;
  collector: { name: string; relationship: string; photoRef: string | null } | null;
  pickupEvent: PickupEventWire | null;
  alerted: boolean;
}

export interface ConcernReceiptWire {
  reference: string;
  routedTo: string;
  /** The academy has nobody on the safeguarding lead rota: no one can read this case yet. */
  noLead: boolean;
  /** With `noLead`: the academy's owners and admins were told (no detail). */
  ownerTold: boolean;
}

export interface SafeguardingNoteWire {
  at: string;
  by: string;
  byName: string;
  text: string;
  status: string | null;
}

export interface SafeguardingCaseRowWire {
  id: string;
  reference: string;
  /** Null: a community report on an item with no tagged athlete. */
  athleteId: string | null;
  athleteName: string;
  category: string;
  severity: string;
  status: string;
  raisedByName: string;
  raisedAt: string;
  assignedToName: string | null;
  triageDueAt: string;
  overdue: boolean;
}

export interface SafeguardingCaseDetailWire extends SafeguardingCaseRowWire {
  summary: string;
  notes: SafeguardingNoteWire[];
  readers: { userId: string; name: string }[];
  allowedTransitions: string[];
  /** Evidence files; each is read through `caseEvidenceUrl`. */
  evidenceFileIds: string[];
  /**
   * A case from the academy community: the name of the member who reported it. Sent only to the
   * safeguarding lead rota (never to a reader the lead added), each time audited as
   * `record.viewed` (CD-26). Absent otherwise; null when the account no longer exists.
   */
  reportedByName?: string | null;
}

export interface SafeguardingQueueWire {
  queue: SafeguardingCaseRowWire[];
  closed: SafeguardingCaseRowWire[];
  dslNames: string[];
  /** Hours to triage by severity that apply to this academy (the platform standard or its own, shorter, value). */
  triageHours: { immediate_risk: number; high: number; medium: number; low: number };
}

export interface CredentialCellWire {
  kind: string;
  status: string;
  expiresOn: string | null;
  issuer: string | null;
  referenceLast4: string | null;
}

export interface CredentialRowWire {
  staffId: string;
  name: string;
  title: string;
  verified: boolean;
  assignmentBlocked: string | null;
  credentials: CredentialCellWire[];
  teams: string[];
}

export interface CredentialBoardWire {
  rows: CredentialRowWire[];
  counts: { verified: number; expiring: number; blocked: number };
  kinds: string[];
  /**
   * ACA-3192 wave f6: the level the rows are narrowed at, from the caller's own grants. `academy`:
   * a root reader who sees every staff member (no line). `node`: a reader granted above teams (a
   * branch), the console says "your {level} teams". `team`: a reader on teams only (a head coach),
   * the console says "your teams".
   */
  scope: "academy" | "node" | "team";
  /**
   * For `node`: the shallowest node the caller holds a reader permission on (one of their own
   * granted paths), so the console names its level in the academy's words. Null otherwise.
   */
  scopePath: string | null;
}

export interface AutonomyPolicyWire {
  region: string;
  bands: { fromAge: number; level: string }[];
}

export interface SafetySettingsWire {
  ratioRules: RatioRuleWire[];
  pickupPolicy: PickupPolicyWire;
  autonomy: AutonomyPolicyWire[];
  leadOptions: { userId: string; name: string }[];
  dslNames: string[];
  ratioPreview: { session: SessionRefWire; ratio: RatioCheckWire }[];
}

export interface ConsentReportRowWire {
  athleteId: string;
  athleteName: string;
  teamName: string | null;
  current: ConsentSetWire;
}

export interface ConsentReportWire {
  /** The kinds the academy asks about (D3); the others keep their stored answers, unshown. */
  visibleKinds: string[];
  rows: ConsentReportRowWire[];
  /**
   * Coverage per kind over the athletes in reach (ACA-2584): `granted` counts only the person's
   * own yes in force (guardian, or an adult athlete for their own kinds); `paper` a paper form on
   * file, in force; `paperLegacy` a migrated staff-recorded yes with no form, in force. A report
   * never adds them together.
   */
  totals: {
    photo: ConsentTotalWire;
    video: ConsentTotalWire;
    medical_sharing: ConsentTotalWire;
    emergency_treatment: ConsentTotalWire;
    transport: ConsentTotalWire;
    data_sharing: ConsentTotalWire;
    marketing: ConsentTotalWire;
    ai: ConsentTotalWire;
    video_analysis: ConsentTotalWire;
    leaderboard_name: ConsentTotalWire;
    skills_challenges: ConsentTotalWire;
    community_video: ConsentTotalWire;
  };
}

export interface ConsentTotalWire {
  granted: number;
  paper: number;
  paperLegacy: number;
  total: number;
}

/** ACA-2584: a paper form staff put on file, as the staff answer shows it. */
export interface PaperFormRecordedWire {
  athleteId: string;
  kind: string;
  paperForm: PaperFormRefWire;
  current: ConsentSetWire;
}

export interface EmergencyRecipientWire {
  userId: string;
  name: string;
  role: string;
  athleteIds: string[];
  /**
   * `status`: "safe" | "need_help" (their own answer) | "reached" (staff confirmed, when closing the
   * alert, that they reached this person another way; `byName` is that staff member, ACA-2251).
   */
  ack: { at: string; status: string; note: string | null; byName?: string | null } | null;
  /**
   * "not_delivered": the alert could not be delivered to this recipient (ACA-2242: their emergency
   * push failed, the one automatic re-send too) and they have not acknowledged. Null otherwise.
   */
  delivery?: "not_delivered" | null;
  /**
   * Why it was not delivered (ACA-2251): "failed" (the push and its one re-send failed) or
   * "no_device" (no working device, or the provider answered "bounced"). Null when delivered.
   */
  deliveryReason?: "failed" | "no_device" | null;
}

export interface RollCallWire {
  total: number;
  acknowledged: number;
  needHelp: number;
  /** Recipients the alert could not be delivered to who have not acknowledged (ACA-2242). */
  notDelivered?: number;
  pending: EmergencyRecipientWire[];
  rate: number;
}

export interface EmergencyBroadcastWire {
  id: string;
  kind: string;
  title: string;
  message: string;
  eventIds: string[];
  sentBy: string;
  sentByName: string;
  sentAt: string;
  recipients: EmergencyRecipientWire[];
  closedAt: string | null;
  /**
   * When the first recipients were handed off: from then on the alert is live for coaches and
   * families. Null = "Not sent" (nobody was told: Send again or Discard; no roll-call).
   */
  notifiedAt: string | null;
  /** Recipients handed off so far, of `recipients.length` ("Sending: n of N"). */
  handedOff: number;
  /** Every recipient was handed off ("Sent"); null while sending or not sent. */
  handoffCompletedAt: string | null;
  /**
   * When the send (or Send again) asked for the hand-off. With `notifiedAt` null and no give-up the
   * alert reads "Sending to N" (the job delivers in the background; coaches and families see it from
   * the moment their own chunk is confirmed).
   */
  handoffRequestedAt: string | null;
  /**
   * The sweeper gave up on the hand-off after repeated attempts and on-call was paged: the alert
   * reads "not sent to everyone" and the console offers Send again.
   */
  handoffGaveUpAt: string | null;
  /** Staff discarded the alert before anyone was told (it is closed and never went out). */
  discardedAt: string | null;
  /** Sessions the "cancel sessions" step cancelled (0 when none were asked or none could be). */
  sessionsCancelled: number;
  /** Sessions it was asked to cancel but left as they were, with the reason. */
  notCancelled: SessionNotCancelledWire[];
  /**
   * The sender asked to cancel the sessions, the alert went out, and the step has no result yet.
   * The console offers "Cancel the sessions" (it runs on Send again), disabled while cancelRunning.
   */
  cancelPending: boolean;
  /** The cancel step has no result yet and another run still holds its five-minute lease. */
  cancelRunning: boolean;
  /**
   * On a send / Send again answer only: false when recipients are left and the job that hands
   * them off couldn't be staged (staff: "Send to the rest").
   */
  restQueued?: boolean;
  rollCall: RollCallWire;
  sessions: SessionRefWire[];
}

/**
 * A session `sendEmergencyBroadcast` was asked to cancel but did not. The alert went out first
 * regardless; the console says "Alert sent. N sessions could not be cancelled".
 *   academy_read_only  the academy is read-only: cancelling is a bulk administrative act on the
 *                      schedule, outside the safety acts, so nothing is cancelled
 *   academy_suspended  the same, while the academy is suspended
 *   cancel_failed      scheduling refused or failed; `message` is its answer
 */
export interface SessionNotCancelledWire {
  eventId: string;
  reason: "academy_read_only" | "academy_suspended" | "cancel_failed";
  message: string;
}

/** What `sendEmergencyBroadcast` / "Send again" answer: the broadcast as it stands now. */
export type SentEmergencyBroadcastWire = EmergencyBroadcastWire;

export interface EmergencyCandidateWire {
  session: SessionRefWire;
  recipients: number;
}

export interface AdminPickupEventWire extends PickupEventWire {
  athleteName: string;
}

export interface AdminPickupEventsResponseWire {
  events: AdminPickupEventWire[];
  nextCursor: string | null;
}

// --- first-use family consent (owner decision 27 Nov 2026) ---------------------------------------

/** A legal document the family consent step links to (a public page). */
export interface FamilyConsentDocumentWire {
  kind: "privacy_notice" | "dpa" | "sub_processors";
  version: string;
  path: string;
}

/** Where the data is stored and processed, as values (the apps turn them into words). */
export interface FamilyConsentLocationsWire {
  storage: { provider: string; region: string; place: string };
  ai: string[];
  video: string[];
}

/**
 * The caller's first-use family consent (`GET /safety/family-consent`). `blocking` is the server's
 * answer the apps rely on (AGENTS rule 5): while it is true the guardian's app shows the consent
 * step before anything else. Ids and versions only: never the consent text, never a child's name.
 *   state  not_needed (no child under 18 here) · given · ask_again (a yes to an older version) ·
 *          required (no decision, or withdrawn)
 *   children  each child under 18 the caller is a guardian of: `unlocked` is whether video
 *          analysis, Academorix AI and wearables may process the child's data (the standing
 *          decision, whoever made it, is a current yes); `pending` is whether the caller still
 *          has to answer for that child
 *   canRecord  false while the academy is read-only: an answer cannot be recorded, and the
 *          gated features stay off
 */
export interface FamilyConsentStatusWire {
  version: string;
  state: "not_needed" | "given" | "ask_again" | "required";
  blocking: boolean;
  canRecord: boolean;
  given: { at: string; version: string; channel: "mobile" | "console" | null } | null;
  documents: FamilyConsentDocumentWire[];
  locations: FamilyConsentLocationsWire;
  features: ("video_analysis" | "ai" | "wearables")[];
  children: { athleteId: string; unlocked: boolean; pending: boolean }[];
}

/** One family (a guardian) in the console's read-only family consent report. */
export interface FamilyConsentReportRowWire {
  guardianUserId: string;
  guardianName: string;
  state: "given" | "ask_again" | "required";
  given: { at: string; version: string; channel: "mobile" | "console" | null } | null;
  children: { athleteId: string; athleteName: string; unlocked: boolean }[];
}

export interface FamilyConsentReportWire {
  version: string;
  rows: FamilyConsentReportRowWire[];
  totals: { given: number; askAgain: number; required: number; total: number };
}
