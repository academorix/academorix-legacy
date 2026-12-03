/*
 * Wire shapes for people. Field-for-field the @academorix/api / @academorix/domain read models
 * (checked by platform/service-kit/__tests__/contracts.test.ts), with branded ids and literal unions widened to strings
 * for Encore's parser. Fields another service owns (attendance, balances, memberships,
 * invoices) are present and null / empty here; the client composes them from their owners.
 */

export interface MoneyWire {
  amountMinor: number;
  currency: string;
}

/** A character avatar: preset ids only (`AvatarConfigWire` in @academorix/domain). */
export interface AvatarWire {
  style: string | null;
  head: string | null;
  skin: string | null;
  hair: string | null;
  expression: string | null;
  background: string | null;
  extras: string[];
  /** A ready-made character id (`AVATAR_CHARACTERS`); present only when one was picked. */
  character?: string;
}

export interface AthleteWire {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  photoUrl: string | null;
  /** The chosen character avatar; null = the athlete's default. Shown wherever they are. */
  avatar?: AvatarWire | null;
  /** The day the athlete joined the academy (drives the "new joiner" badge). */
  joinedOn?: string;
  status: string;
  personId: string | null;
  medicalNotes: string | null;
  /** Optimistic lock of the profile fields: pass it back to `updateAthlete` as `expectedVersion`. */
  version: number;
}

export interface TeamRefWire {
  id: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
}

export interface CommunicationWire {
  channels: string[];
  language: string;
}

export interface ConsentRecordWire {
  by: string | null;
  at: string | null;
}

export interface GuardianLinkWire {
  athleteId: string;
  userId: string;
  relationship: string;
  isPrimary: boolean;
  consents: Record<string, boolean>;
  consentLog: Record<string, ConsentRecordWire>;
  order: number;
  custodyNote: string | null;
  /** Staff only (ACA-2776): false when the academy recorded no parental authority. */
  parentalAuthority?: boolean;
  canPickUp: boolean;
  communication: CommunicationWire;
}

export interface GuardianUserWire {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string;
}

export interface GuardianViewWire extends GuardianLinkWire {
  user: GuardianUserWire;
  isPayer: boolean;
  /** pending_claim | pending_confirmation | active | suspended (spec 052). */
  linkStatus: string;
}

export interface EffectiveConsentWire {
  granted: boolean;
  by: string | null;
  at: string | null;
  byName: string | null;
  /**
   * ACA-2584 (CTO ruling, FIG-88): who stands behind the Consent Centre's answer. person (the
   * guardian's own) | paper ("Paper form on file", attested by staff) | paper_legacy (recorded by
   * staff before the ruling, no form attached; waiting for the guardian). Absent: no decision.
   */
  basis?: "person" | "paper" | "paper_legacy";
  /**
   * R4: a migrated tick nobody's name was recorded with: "Recorded by the academy, not
   * confirmed", never counted in coverage.
   */
  unattributed?: boolean;
  /** R2: a paper form received after a guardian's own no, waiting for the guardian to confirm. */
  pendingPaper?: boolean;
}

export type ConsentSummaryWire = Record<string, EffectiveConsentWire>;

export interface DocumentViewWire {
  id: string;
  athleteId: string;
  type: string;
  label: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  uploadedBy: string;
  uploadedAt: string;
  fileId: string | null;
  archivedAt: string | null;
  /** The record that replaced this one (row 2.62); null while it is current. */
  replacedById: string | null;
  rejection?: { rejectedBy: string; rejectedAt: string; reason: string } | null;
  typeLabel: string;
  numberMasked: string | null;
  status: string;
  daysToExpiry: number | null;
  uploadedByName: string;
  verifiedByName: string | null;
  canEdit: boolean;
}

export interface EnrollmentWire {
  id: string;
  athleteId: string;
  teamId: string;
  seasonId: string;
  sportKey: string;
  squadRole: string;
  jerseyNumber: number | null;
  startedOn: string;
  endedOn: string | null;
  endReason: string | null;
  transferId: string | null;
  attributeSetVersion: number;
  attributes: Record<string, number | string | boolean>;
}

export interface EligibilityCheckWire {
  key: string;
  state: string;
  label: string;
  detail: string;
}

export interface RequirementStateWire {
  id: string;
  label: string;
  documentId: string | null;
  state: string;
}

export interface EligibilityResultWire {
  status: string;
  checks: EligibilityCheckWire[];
  requirements: RequirementStateWire[];
}

export interface PlacementEligibilityWire {
  enrollmentId: string;
  team: TeamRefWire;
  seasonId: string;
  seasonName: string;
  result: EligibilityResultWire;
}

export interface AthleteEligibilityWire {
  status: string | null;
  medicalClearance: string;
  placements: PlacementEligibilityWire[];
}

export interface CarryOverWire {
  attributes: boolean;
  squadRole: boolean;
  jerseyNumber: boolean;
}

export interface TransferViewWire {
  id: string;
  athleteId: string;
  kind: string;
  fromEnrollmentId: string;
  fromTeamId: string;
  toTeamId: string;
  fromBranchScopeId: string;
  toBranchScopeId: string;
  effectiveOn: string;
  reason: string;
  carryOver: CarryOverWire;
  status: string;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  completedBy: string | null;
  completedAt: string | null;
  toEnrollmentId: string | null;
  athleteName: string;
  fromTeam: TeamRefWire;
  toTeam: TeamRefWire;
  fromBranchName: string;
  toBranchName: string;
  toSeasonName: string;
  requestedByName: string;
  decidedByName: string | null;
  canDecide: boolean;
  canComplete: boolean;
  completeBlockedReason: string | null;
}

export interface TimelineEntryWire {
  id: string;
  on: string;
  kind: string;
  title: string;
  detail: string | null;
}

export interface AdminAthleteRowWire {
  athlete: AthleteWire;
  age: number;
  teams: TeamRefWire[];
  guardians: {
    name: string;
    phone: string | null;
    email: string;
    isPayer: boolean;
    userId: string;
    relationship: string;
    isPrimary: boolean;
  }[];
  membershipStatus: string | null;
  attendanceRate: number | null;
  sports: string[];
  branches: { scopeId: string; name: string }[];
  eligibility: string | null;
  documentAlerts: { expiring: number; expired: number; missing: number };
  openTransfer: { id: string; status: string; toTeamName: string } | null;
  balance: MoneyWire | null;
  lastAttendedOn: string | null;
  /**
   * The athlete's next scheduled session across their active teams (ACA-2678): null when none is
   * scheduled, or when the schedule could not be read (the list still loads).
   */
  nextSession: {
    eventId: string;
    title: string;
    kind: string;
    startsAt: string;
    teamName: string;
  } | null;
  /**
   * How late the family is on fees (ACA-2678): the oldest payable invoice past its due day, in whole
   * days, and the late total. Null when nothing is late, when the caller may not see family
   * money (`households.view` at the athlete's scope), or when commerce could not answer.
   */
  feeLate: { daysLate: number; oldestDueOn: string; amount: MoneyWire } | null;
}

/** One athlete in a picker (a form that needs to choose an athlete): a name and the teams, nothing else (CN-23, N6-8). */
export interface AthletePickerRowWire {
  id: string;
  firstName: string;
  lastName: string;
  teams: { id: string; name: string }[];
}

export interface AdminAthletePageWire {
  items: AdminAthleteRowWire[];
  nextCursor: string | null;
  total: number;
}

export interface StatusActionOptionWire {
  action: string;
  blockedReason: string | null;
  reasonRequired: boolean;
}

/** Who chose an athlete's character and when (ACA-3346); see character-choice.function.ts. */
export interface AthleteCharacterChoiceWire {
  /** The guardian or the athlete who chose it; null when no longer known. */
  byName: string | null;
  /** When it was chosen (ISO); null for a choice saved before it was recorded. */
  at: string | null;
}

export interface AdminAthleteDetailWire {
  athlete: AthleteWire;
  age: number;
  lastStatusChange: { action: string; reason: string | null; at: string; byName: string } | null;
  /**
   * The athlete's character (ACA-3346): who chose it and when; null while none is chosen and the
   * default cast character shows. Only the family chooses it; staff read this line only.
   */
  characterChoice: AthleteCharacterChoiceWire | null;
  statusActions: StatusActionOptionWire[];
  guardians: GuardianViewWire[];
  consents: ConsentSummaryWire;
  documents: DocumentViewWire[];
  enrollments: (EnrollmentWire & { team: TeamRefWire; branchName: string; seasonName: string })[];
  transfers: TransferViewWire[];
  timeline: TimelineEntryWire[];
  eligibility: AthleteEligibilityWire;
  attendance: {
    rate: number | null;
    recent: {
      eventId: string;
      title: string;
      startsAt: string;
      teamName: string;
      status: string | null;
    }[];
  };
  membership: {
    id: string;
    status: string;
    planName: string;
    payerUserId: string;
    payerName: string;
  } | null;
  can: {
    edit: boolean;
    changeStatus: boolean;
    manageGuardians: boolean;
    manageDocuments: boolean;
    verifyDocuments: boolean;
    enroll: boolean;
    requestTransfer: boolean;
    decideTransfers: boolean;
    overrideAge: boolean;
    assess: boolean;
  };
}

/** The mobile athlete screen (coach / guardian / self) — the people half of `AthleteDetail`. */
export interface AthleteProfileWire {
  athlete: AthleteWire;
  age: number;
  enrollments: (EnrollmentWire & { team: TeamRefWire })[];
  /** Ended enrollments (past seasons), oldest first — the player card's season history. */
  pastEnrollments: (EnrollmentWire & { team: TeamRefWire; seasonName: string })[];
  guardians: GuardianViewWire[];
  consents: ConsentSummaryWire;
  documents: DocumentViewWire[];
  documentAlerts: { expiring: number; expired: number };
  eligibility: AthleteEligibilityWire;
  /** staff | guardian | coach | self */
  viewer: string;
  can: {
    editConsents: boolean;
    editPreferences: boolean;
    addDocument: boolean;
    /** The athlete's guardians and the athlete themself may change their avatar. */
    editAvatar: boolean;
  };
}

export interface EligibilityPreviewWire {
  team: TeamRefWire & {
    branchName: string;
    seasonId: string;
    seasonName: string;
    capacity: number;
    enrolled: number;
  };
  ageGroupForDob: string;
  result: EligibilityResultWire;
  enrollmentBlockedReason: string | null;
  canOverrideAge: boolean;
}

export interface TransferPreviewWire {
  kind: string;
  from: { team: TeamRefWire; branchName: string; seasonName: string };
  to: { team: TeamRefWire; branchName: string; seasonName: string };
  carryOver: CarryOverWire;
  eligibility: EligibilityResultWire;
  blockedReason: string | null;
  approverRoles: string[];
  canRequest: boolean;
}

/**
 * `createAthlete` result. The first membership and invoice are created by commerce from the
 * `athlete-registered` event, so they are always null here (`membershipRequested` says one was
 * asked for).
 */
export interface CreateAthleteResultWire {
  athlete: AthleteWire;
  guardians: GuardianViewWire[];
  documents: DocumentViewWire[];
  enrollment: EnrollmentWire | null;
  membership: null;
  invoice: null;
  membershipRequested: boolean;
}

export interface BulkResultWire {
  updated: string[];
  failed: { athleteId: string; reason: string }[];
}

export interface FieldErrorWire {
  field: string;
  message: string;
  /** Stable reason the console translates (`import.ageRange`); the message stays the English fallback. */
  code?: string;
  params?: Record<string, string>;
}

export interface ImportRowWire {
  line: number;
  raw: Record<string, string>;
  row: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender: string;
    guardian: {
      firstName: string;
      lastName: string;
      email: string;
      phone: string | null;
      relationship: string;
    } | null;
    teamId: string | null;
    jerseyNumber: number | null;
  } | null;
  errors: FieldErrorWire[];
  warnings: FieldErrorWire[];
}

export interface ImportResultWire {
  report: {
    fileErrors: string[];
    columns: string[];
    ignoredColumns: string[];
    rows: ImportRowWire[];
    total: number;
    valid: number;
    invalid: number;
  };
  dryRun: boolean;
  /** Public athlete ids a commit created inside the request (empty on a dry run or when queued). */
  created: string[];
  /** Rows that were not created, each with a reason safe to show (empty on a dry run). */
  failed: { line: number; reason: string }[];
  /** Rows whose athlete was created but whose invite or notices did not all go out. */
  incomplete: { line: number; reason: string }[];
  /** The commit's background job (row 20.14), to follow in the notification centre; null on a dry run. */
  jobId: string | null;
  /** True when the commit runs in the background: `created` is empty and the job reports the rest. */
  queued: boolean;
}

export interface ArchiveResultWire {
  archived: string[];
  failed: { id: string; reason: string }[];
}

export interface HouseholdGuardianWire {
  user: GuardianUserWire;
  isYou: boolean;
  children: {
    athleteId: string;
    firstName: string;
    relationship: string;
    isPrimary: boolean;
    isPayer: boolean;
    canPickUp: boolean;
  }[];
}

/** `GET /people/family` — the people half of the family overview (children + household). */
export interface FamilyPeopleWire {
  children: {
    athlete: AthleteWire;
    age: number;
    enrollments: (EnrollmentWire & { team: TeamRefWire })[];
    isPayer: boolean;
  }[];
  guardians: HouseholdGuardianWire[];
}

// --- enrollment / CRM -------------------------------------------------------------------------

export interface TrialSessionViewWire {
  id: string;
  title: string;
  sportKey: string;
  teamId: string | null;
  teamName: string | null;
  branchName: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  booked: number;
  capacity: number;
  blocker: string | null;
}

export interface TrialBookingViewWire {
  id: string;
  eventId: string;
  leadId: string | null;
  registrationId: string | null;
  childName: string;
  status: string;
  outcome: string | null;
  note: string | null;
  bookedAt: string;
  bookedByUserId: string | null;
  session: { id: string; title: string; startsAt: string; venue: string; teamName: string | null };
}

export interface LeadViewWire {
  id: string;
  stage: string;
  source: string;
  sourceDetail: string | null;
  referredByUserId: string | null;
  contact: { firstName: string; lastName: string; email: string | null; phone: string | null };
  child: { firstName: string; dateOfBirth: string | null } | null;
  sportKey: string | null;
  branchScopeId: string | null;
  ownerUserId: string | null;
  consent: { marketing: boolean; recordedAt: string | null; via: string | null };
  followUpOn: string | null;
  lostReason: string | null;
  trialBookingId: string | null;
  registrationId: string | null;
  createdAt: string;
  updatedAt: string;
  stageChangedAt: string;
  ownerName: string | null;
  referredByName: string | null;
  followUp: string;
  trial: TrialBookingViewWire | null;
  lastActivityAt: string | null;
  moves: string[];
  marketingBlocker: string | null;
  can: { edit: boolean; message: boolean };
}

export interface LeadActivityViewWire {
  id: string;
  leadId: string;
  kind: string;
  body: string;
  at: string;
  byUserId: string | null;
  purpose?: string;
  byName: string | null;
}

export interface SourceStatWire {
  source: string;
  total: number;
  open: number;
  won: number;
  lost: number;
  conversion: number | null;
}

export interface LeadBoardWire {
  leads: LeadViewWire[];
  sources: SourceStatWire[];
  followUpsDue: number;
  can: { create: boolean; edit: boolean; message: boolean };
}

export interface RegistrationViewWire {
  id: string;
  channel: string;
  status: string;
  submittedAt: string;
  child: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender: string;
    medicalNotes?: string | null;
  };
  athleteId: string | null;
  guardian: {
    userId: string | null;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
  };
  sportKey: string;
  preferredTeamId: string | null;
  windowId: string | null;
  marketingConsent: boolean;
  message: string | null;
  leadId: string | null;
  decidedAt: string | null;
  decidedByUserId: string | null;
  declineReason: string | null;
  result: {
    athleteId: string | null;
    teamId: string | null;
    enrollmentId: string | null;
    invoiceId: string | null;
    waitlistEntryId: string | null;
  } | null;
  age: number;
  preferredTeamName: string | null;
  resultTeamName: string | null;
  waitlistPosition: number | null;
  can: { review: boolean; withdraw: boolean };
  /** The academy's own questions (row 12.37): the form version answered and the answers. */
  form: RegistrationAnswersWire | null;
}

export interface RegistrationAnswersWire {
  key: string;
  version: number;
  answers: Record<string, unknown>;
}

/** A published form version (services/platform/forms StoredForm document; typed by the client). */
export interface RegistrationFormWire {
  key: string;
  version: number;
  document: unknown;
}

export interface LeadDetailWire {
  lead: LeadViewWire;
  activities: LeadActivityViewWire[];
  registration: RegistrationViewWire | null;
}

export interface MessageLeadsResultWire {
  sent: string[];
  skipped: { leadId: string; name: string; reason: string }[];
}

export interface PlanRefWire {
  id: string;
  name: string;
  price: MoneyWire;
}

export interface PlacementOptionWire {
  teamId: string;
  teamName: string;
  sportKey: string;
  ageGroup: string;
  branchName: string;
  capacity: number;
  enrolled: number;
  openOffers: number;
  waiting: number;
  free: number;
  window: { id: string; name: string; remaining: number | null } | null;
  eligible: boolean;
  ageNote: string | null;
  plan: PlanRefWire | null;
}

export interface RegistrationDetailWire {
  registration: RegistrationViewWire;
  placements: PlacementOptionWire[];
  lead: { id: string; stage: string; source: string } | null;
  duplicateOf: { id: string; name: string } | null;
}

/** One kit line staff hand out at registration (ACA-1912): a product, its size, how many. */
export interface RegistrationKitItemWire {
  productId: string;
  /** The size; absent or empty for a product without sizes. */
  variant?: string | null;
  /** A whole number from 1 to 50. */
  quantity: number;
}

/**
 * One line of kit a registration was handed (ACA-1912), read from the one stock ledger in
 * commerce: the `issued` movement and, once the registration was declined or withdrawn, its
 * compensating reversal. Staff with `registrations.review` only.
 */
export interface RegistrationKitLineWire {
  movementId: string;
  registrationId: string;
  /** The member the kit was handed to; null when the registration named no athlete yet. */
  athleteId: string | null;
  productId: string;
  productName: string;
  variant: string | null;
  /** The node (branch) whose shelf it came from. */
  scopeId: string;
  quantity: number;
  byUserId: string | null;
  issuedAt: string;
  /** The compensating movement; null while the kit is still handed out. */
  reversalMovementId: string | null;
  reversedAt: string | null;
}

/**
 * The answer of the registration kit put-back retry (ACA-1912 follow-up, 30 Nov): how many of the
 * registration's dead-lettered put-back rows this call put back on the relay's queue (0 when asked
 * again), and how many of its rows are queued or retrying now. Ids and counts only.
 */
export interface RegistrationKitPutBackRetryWire {
  registrationId: string;
  requeued: number;
  open: number;
}

export interface RegistrationOptionsWire {
  academyName: string;
  programmes: {
    sportKey: string;
    label: string;
    window: { id: string; name: string; closesAt: string } | null;
    teams: { id: string; name: string; ageGroup: string; branchName: string; full: boolean }[];
  }[];
  /** The academy's own registration questions (row 12.37); null = none. Answer them as `form`. */
  form: RegistrationFormWire | null;
}

export interface OfferCountdownWire {
  msLeft: number;
  label: string;
  urgent: boolean;
  expired: boolean;
}

export interface OfferViewWire {
  id: string;
  teamId: string;
  waitlistEntryId: string | null;
  registrationId: string | null;
  athleteId: string | null;
  child: { firstName: string; lastName: string; dateOfBirth: string; gender?: string };
  guardianUserId: string;
  origin: string;
  planId: string | null;
  status: string;
  sentAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedByUserId: string | null;
  reason: string | null;
  invoiceId: string | null;
  enrollmentId: string | null;
  state: string;
  countdown: OfferCountdownWire | null;
  teamName: string;
  sportKey: string;
  guardianName: string;
  childName: string;
  payLink: {
    invoiceId: string;
    number: string;
    amountDue: MoneyWire;
    status: string;
    path: string;
  } | null;
  plan: PlanRefWire | null;
  can: { withdraw: boolean; extend: boolean; respond: boolean; respondOnBehalf: boolean };
}

export interface WaitlistEntryViewWire {
  id: string;
  teamId: string;
  windowId: string | null;
  registrationId: string | null;
  athleteId: string | null;
  child: { firstName: string; lastName: string; dateOfBirth: string; gender?: string };
  guardianUserId: string;
  priority: string;
  status: string;
  joinedAt: string;
  offerId: string | null;
  note: string | null;
  position: number | null;
  guardianName: string;
  age: number;
  offer: OfferViewWire | null;
}

export interface WaitlistTeamViewWire {
  team: { id: string; name: string; sportKey: string; ageGroup: string; branchName: string };
  capacity: number;
  enrolled: number;
  openOffers: number;
  free: number;
  window: { id: string; name: string; remaining: number | null } | null;
  waiting: number;
  entries: WaitlistEntryViewWire[];
}

export interface WaitlistBoardWire {
  teams: WaitlistTeamViewWire[];
  can: { manage: boolean };
}

export interface WaitlistRunResultWire {
  offered: OfferViewWire[];
  expired: OfferViewWire[];
}

export interface FamilyEnrollmentWire {
  registrations: RegistrationViewWire[];
  waitlist: {
    entryId: string;
    childName: string;
    teamName: string;
    sportKey: string;
    status: string;
    priority: string;
    position: number | null;
    waitingCount: number;
    joinedAt: string;
  }[];
  offers: OfferViewWire[];
}

// --- households (GET /people/households) ---------------------------------------------------

export interface AdminHouseholdGuardianWire {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  relationships: { athleteId: string; relationship: string }[];
  isPrimary: boolean;
  isPayer: boolean;
  communication: CommunicationWire;
}

export interface AdminHouseholdChildWire {
  athleteId: string;
  name: string;
  firstName: string;
  age: number;
  teams: string;
  status: string;
  balance: MoneyWire | null;
  /** Given by the guardian themself, in force (ACA-2584). */
  consents: { photo: boolean; medical: boolean; transport: boolean };
  /** given | paper | paper_legacy | not_given, per consent (ACA-2584). */
  consentStanding: { photo: string; medical: string; transport: string };
}

export interface AdminHouseholdRowWire {
  id: string;
  name: string;
  guardians: AdminHouseholdGuardianWire[];
  children: AdminHouseholdChildWire[];
  payerUserIds: string[];
  balance: MoneyWire | null;
  branches: string[];
  branchScopeIds: string[];
  contactPreference: CommunicationWire | null;
  /** ACA-2584: `granted` is the guardian's own yes only; paper and legacy paper apart. */
  consents: { status: string; granted: number; paper: number; paperLegacy: number; total: number };
}

export interface AdminHouseholdPageWire {
  items: AdminHouseholdRowWire[];
  nextCursor: string | null;
  total: number;
}

// --- Teams › Trials (TrialsApi) -----------------------------------------------------------------

export interface TrialSlotViewWire {
  id: string;
  teamId: string;
  teamName: string;
  sportKey: string;
  branchName: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  invited: number;
  attended: number;
  past: boolean;
}

export interface TrialCandidateViewWire {
  id: string;
  slotId: string;
  teamId: string;
  teamName: string;
  startsAt: string;
  child: { firstName: string; lastName: string; dateOfBirth: string; gender: string; age: number };
  /** Null unless the caller runs the board (`leads.manage`): a coach never sees contact details. */
  guardian: { name: string; email: string; phone: string | null } | null;
  source: string | null;
  status: string;
  decision: string | null;
  note: string | null;
  registrationId: string | null;
  invitedAt: string;
  can: { attend: boolean; decide: boolean; convert: boolean };
  // --- additive (AI scope wave 2, video.trialDay): the trial's video consent.
  /**
   * The recorded video consent (null: never asked, which counts as no). `valid`: granted, by the
   * right person for the trialist's age today, against the current text. Who recorded it is
   * kept server-side (the audit), not sent.
   */
  videoConsent?: TrialVideoConsentWire | null;
  /** May the caller record the video consent (`leads.manage` or `registrations.review` there). */
  canRecordVideoConsent?: boolean;
}

export interface TrialVideoConsentWire {
  granted: boolean;
  /**
   * guardian | trialist | paper_form. ACA-2584 (CTO ruling, FIG-88): staff never record the
   * family's consent; `paper_form` is a signed paper form staff put on file ("Paper form on
   * file"), which the guardian may confirm or withdraw in the family app.
   */
  givenBy: string;
  recordedAt: string;
  valid: boolean;
  /**
   * R2 (ACA-2584): a paper form received after the guardian's own no: "received, waiting for the
   * guardian to confirm". Video stays off until the guardian confirms it in the family app.
   */
  pending?: boolean;
  /** The paper form behind a `paper_form` consent: a scan is attached, its form version; legacy. */
  paperForm?: {
    hasFile: boolean;
    formTemplateId: string | null;
    formVersion: number | null;
    attestedAt: string;
    legacy: boolean;
  } | null;
}

export interface TrialBoardWire {
  slots: TrialSlotViewWire[];
  candidates: TrialCandidateViewWire[];
  /** Enrollment's lead-linked bookings on trial sessions in reach — the same rows Leads shows. */
  leadBookings: TrialBookingViewWire[];
  teams: { id: string; name: string; sportKey: string; branchName: string }[];
  can: { invite: boolean; schedule: boolean };
}
