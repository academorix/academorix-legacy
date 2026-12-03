import { consoleRolesWith } from "@academorix/iam";
import type {
  AttendanceMark,
  AttendanceSheet,
  TodayRegister,
  Athlete,
  AttributeValues,
  Announcement,
  Branch,
  Enrollment,
  EventKind,
  Id,
  ImportJobFields,
  Invoice,
  InvoiceStatus,
  Me,
  Membership,
  MembershipPlan,
  PaymentMethod,
  Persona,
  Region,
  Rsvp,
  RsvpStatus,
  RsvpSummary,
  ScheduledEvent,
  Season,
  Staff,
  Team,
  Tenant,
  CoachRole,
  GuardianLink,
  User,
  Money,
  MembershipStatus,
  Role,
  SportKey,
  IsoDate,
  AgeRule,
  BranchDraft,
  Organization,
  RegistrationState,
  RegistrationWindow,
  RolloverItem,
  SeasonDraft,
  SeasonStatus,
  StructureTerminology,
  Terminology,
  TenantSport,
  WindowScope,
  Capability,
  AthleteDocument,
  AthleteDraft,
  AthleteStatus,
  AthleteStatusAction,
  AthleteTransfer,
  CommunicationPrefs,
  ConsentBasis,
  ConsentKind,
  DocumentDraft,
  DocumentStatus,
  EffectiveConsent,
  EligibilityResult,
  EligibilityStatus,
  EnrollmentEndReason,
  GuardianIdentity,
  ImportReport,
  MedicalClearance,
  Relationship,
  SquadRole,
  TimelineEntry,
  TransferCarryOver,
  TransferKind,
  TransferStatus,
  AttendanceStatus,
  CustomAttributeDef,
  CustomAttributeDraft,
  CustomAttributeEntity,
  CustomAttributeLabel,
  CustomAttributeType,
  CustomAttributeValidation,
  CustomAttributeValue,
  AvatarConfig,
  AvatarConfigWire,
  StaffPhotoStatus,
  Conflict,
  CoachWorkload,
  FeedOwner,
  CalendarProvider,
} from "@academorix/domain";
import type {
  CalendarFeedCreated,
  CalendarReturn,
  CalendarFeedList,
  CalendarFeedView,
  CalendarSyncPrefs,
  CalendarSyncState,
  ScheduleBoard,
  ScheduleBoardQuery,
  SessionCancelInput,
  SessionCreateResult,
  SessionDraft,
  SessionDraftPreview,
  SessionMoveInput,
  SessionMovePreview,
  SessionMoveResult,
} from "./academy/scheduling";
import type { FeePlan } from "./money/commerce";
import type { Idempotent } from "./idempotency";

/*
 * Read models are shaped for screens (one request per screen), the way the
 * Encore endpoints will return them. Tenant and scope are never parameters —
 * they come from the session on the server.
 */

export interface TenantContext {
  tenant: Tenant;
  regions: readonly Region[];
  branches: readonly Branch[];
  seasons: readonly Season[];
  activeSeasonId: Id<"season"> | null;
}

export type TeamRef = Pick<Team, "id" | "name" | "sportKey" | "ageGroup" | "level">;

export interface EventSummary {
  event: ScheduledEvent;
  team: TeamRef;
  branchName: string;
  rsvp: RsvpSummary;
  /** RSVPs for the caller's own children (family) or self (athlete); empty for coaches. */
  mine: readonly (Rsvp & {
    athlete: Pick<Athlete, "id" | "firstName" | "lastName" | "photoUrl">;
  })[];
  /** Series the session belongs to — "Weekly · Mon, Wed" (null for one-offs). */
  recurrence?: { seriesId: Id<"series">; label: string } | null;
  /** Scheduling conflicts — staff views only (families never see them). */
  conflicts?: readonly Conflict[];
}

export interface RosterEntry {
  athlete: Athlete;
  enrollment: Enrollment;
  age: number;
  /** Whole percent 0–100 of confirmed sessions attended (present or late); null when none recorded. */
  attendanceRate: number | null;
}

/** A session's picture (ACA-706): its checked, EXIF-free copy, signed for this read (minutes). */
export interface EventPicture {
  /** fil_… */
  fileId: string;
  /** null while the picture is being checked or its shown copy isn't made yet. */
  url: string | null;
  expiresAt: string | null;
}

/** The picture of the venue a session is held at (ACA-706), signed the same way. */
export interface VenuePicture extends EventPicture {
  /** res_… of the venue. */
  resourceId: string;
  venueName: string;
}

export interface EventDetail extends EventSummary {
  coaches: readonly (Staff & { role: CoachRole })[];
  /** Full invitation list — present for coaches; for families only their own children. */
  rsvps: readonly (Rsvp & {
    athlete: Pick<Athlete, "id" | "firstName" | "lastName" | "photoUrl">;
  })[];
  attendance: AttendanceSheet | null;
  canManage: boolean;
  lastChasedAt: string | null;
  /** The session's picture (ACA-706), for everyone who may see the session; absent or null = none. */
  picture?: EventPicture | null;
  /** The session's venue's picture (ACA-706), shown when the session has none of its own. */
  venuePicture?: VenuePicture | null;
}

export interface TeamSummary {
  team: Team;
  branchName: string;
  role: CoachRole;
  athleteCount: number;
  nextEvent: EventSummary | null;
}

export interface TeamDetail {
  team: Team;
  branchName: string;
  seasonName: string;
  coaches: readonly (Staff & { role: CoachRole })[];
  roster: readonly RosterEntry[];
  upcoming: readonly EventSummary[];
  canManage: boolean;
}

export interface AthleteDetail {
  athlete: Athlete;
  age: number;
  enrollments: readonly (Enrollment & { team: TeamRef })[];
  /** Ended enrollments (past seasons), oldest first — the player card's season history. */
  pastEnrollments: readonly (Enrollment & { team: TeamRef; seasonName: string })[];
  /** Primary first, then contact order. */
  guardians: readonly GuardianView[];
  attendanceRate: number | null;
  recent: readonly (EventSummary & { attendance: AttendanceMark["status"] | null })[];
  canEditAttributes: boolean;
  // --- M2 ---
  /** The athlete's effective consents (latest guardian decision per kind). */
  consents: ConsentSummary;
  /** Numbers masked. Coaches see these read-only. */
  documents: readonly DocumentView[];
  documentAlerts: { expiring: number; expired: number };
  eligibility: AthleteEligibility;
  /** What the caller may change on this screen — decided by the server, never recomputed. */
  can: {
    /** Guardians: their own consent decisions for this child. */
    editConsents: boolean;
    /** Guardians: their own communication preferences for this child. */
    editPreferences: boolean;
    /** Guardians and front desk: add a document record (the file arrives with Documents & Media). */
    addDocument: boolean;
    /** Guardians and the athlete themself: change the athlete's character avatar. */
    editAvatar?: boolean;
  };
}

export interface ChildSummary {
  athlete: Athlete;
  age: number;
  enrollments: readonly (Enrollment & { team: TeamRef })[];
  membership: (Membership & { plan: MembershipPlan }) | null;
  /** True when the caller is this membership's payer (D5) — else billing is read-only. */
  isPayer: boolean;
  nextEvent: EventSummary | null;
  attendanceRate: number | null;
}

/** `GET /family` — the one screen a parent lives on. */
export interface FamilyOverview {
  children: readonly ChildSummary[];
  /** Everyone linked to any of the caller's children, one row per person (M2). */
  guardians: readonly HouseholdGuardian[];
  openInvoices: readonly Invoice[];
  paymentMethods: readonly PaymentMethod[];
}

export interface CoachToday {
  today: readonly EventSummary[];
  upcoming: readonly EventSummary[];
  /** Past events whose attendance is still draft/not taken. */
  attendanceDue: readonly EventSummary[];
  pendingRsvps: number;
  /** C1 (spec 057 V.43): this week's planned load vs the last 4 weeks; absent on older servers. */
  workload?: CoachWorkload;
  /** C3: the coach's athletes who missed 2 of their last 3 recorded sessions. */
  atRisk?: readonly CoachAtRiskAthlete[];
}

export interface CoachAtRiskAthlete {
  athlete: Pick<Athlete, "id" | "firstName" | "lastName" | "photoUrl">;
  team: TeamRef;
  missed: number;
  of: number;
  lastAttendedAt: string | null;
}

export interface EventQuery {
  view: Persona;
  from: string;
  to: string;
  teamId?: Id<"team">;
  athleteId?: Id<"athlete">;
}

export interface DemoAccount {
  email: string;
  name: string;
  description: string;
  personas: readonly Persona[];
  /** Present for academy staff who use the web dashboard. */
  consoleRole?: Role;
}

export type MembershipAction = "pause" | "resume" | "cancel_at_period_end" | "reactivate";

/** Spec 057 V.30 — the account data export's state for the signed-in member. */
export interface DataExportStatus {
  last: {
    requestedAt: string;
    status: "queued" | "sent" | "failed" | "expired";
    /** When the emailed link stops working (once sent). */
    expiresAt: string | null;
  } | null;
  /** Earliest time another request is accepted; null = now. */
  nextAllowedAt: string | null;
}

/** The wizard's Structure step (one request). The first branch receives the teams. */
export interface OnboardingStructureInput {
  organizationScopeId: Id<"scope">;
  regionId: string;
  sports: readonly SportKey[];
  branches: readonly { scopeId?: Id<"scope">; name: string; city: string }[];
  season: { name: string; startsOn: IsoDate; endsOn: IsoDate; ageCutoff: IsoDate };
  teams: readonly {
    name: string;
    sportKey: SportKey;
    ageGroup: string;
    level: string;
    capacity: number;
  }[];
}

export interface OnboardingStructureResult {
  branchScopeIds: readonly Id<"scope">[];
  seasonId: Id<"season">;
  teamsCreated: number;
  teamsSkipped: number;
}

/*
 * `AcademorixClient` is generated: `generated/academorix-client.ts` composes this file's
 * `CoreApi` with every per-domain `*Api` contract and carries the method table
 * (`CONTRACT_METHODS`: the Encore endpoint behind each method). After adding a contract
 * interface or a method, run `pnpm --filter @academorix/api gen:contract`; never list the
 * parts by hand.
 */
export type { AcademorixClient } from "./generated/academorix-client";

/** Session, tenant, schedule, coach, family and console methods that have no domain file. */
export interface CoreApi {
  // auth
  signIn(input: { email: string }): Promise<{ token: string }>;
  signOut(): Promise<void>;
  setToken(token: string | null): void;
  me(): Promise<Me>;
  /**
   * The seed's demo accounts, for Dev tools: a local or test-environment build asks the backend
   * (`GET /dev/demo-accounts`, answered only on a test environment, behind Cloudflare Access
   * outside a local run); every other build, and a refusal, is [].
   */
  demoAccounts(): Promise<readonly DemoAccount[]>;
  /**
   * Dev tools "Sign in now" (test environments only): signs a seed account in through
   * `POST /auth/dev/seed-sign-in`, which mints a normal session (the response sets the session
   * cookie, as after a typed code). `permission_denied` for an address that is not a seed account;
   * `not_found` where the environment refuses (production, no valid Cloudflare Access token, a
   * seed account this database doesn't hold); `NotAvailableError` from a build without Dev tools.
   */
  devSeedSignIn(input: { email: string }): Promise<void>;
  /** Request account deletion (App Store guideline 5.1.1(v)). */
  requestAccountDeletion(input: Idempotent): Promise<void>;
  /** Spec 057 V.30: the member's last data-export request and when they may ask again. */
  dataExportStatus(): Promise<DataExportStatus>;
  /**
   * Queue a copy of the member's data, emailed to their account address as a signed link that
   * expires. One request per cooldown (`resource_exhausted` inside it).
   */
  requestDataExport(input: Idempotent): Promise<DataExportStatus>;
  /**
   * Step-up (row 7.10): prove a second factor again — a 6-digit authenticator code or a backup
   * code — so a destructive action (closing the academy) goes through for a few minutes.
   */
  confirmSecondFactor(input: Idempotent & { code: string }): Promise<{ confirmedAt: string }>;
  /**
   * Email a 6-digit code to the member's own address for `confirmSecondFactor` to accept (10
   * minutes, single use): "Take offline" and "Back to the classic site" offer it beside a passkey.
   * Refused for an operator. Answers the address with its middle hidden.
   */
  requestSecondFactorCode(input: Idempotent): Promise<{
    sentTo: string;
    expiresInMinutes: number;
    resendAfterSeconds: number;
  }>;
  /**
   * "This wasn't me" (ACA-2901 f4): the signed, single-use link of an email-unlock notice ends
   * every session of the caller, this one too. Needs a second factor proved in the last few
   * minutes (`step_up_required` until then: confirm, then send the same request again). Refusals:
   * `identity_wasnt_me_link_invalid` (also another member's link), `…_expired`, `…_used`.
   */
  endEverySessionFromNotice(input: Idempotent & { token: string }): Promise<{
    sessionsEnded: number;
  }>;
  /**
   * Lock this session's operator authority now (the Ops app's idle timer, or "Lock"): every
   * operator route refuses it until a second factor is proved again. The account's member use is
   * untouched; for a non-operator it changes nothing.
   */
  lockOperatorSession(
    input: Idempotent & { reason?: "manual" | "idle" },
  ): Promise<{ locked: boolean }>;
  /** Profile completion (spec 057 V.35): the caller's own preferred name; null clears it. */
  saveMyProfile(
    input: Idempotent & { preferredName: string | null },
  ): Promise<{ preferredName: string | null }>;
  /**
   * The caller's own character avatar (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"): preset ids checked by
   * `parseAvatarConfig(…, "member")` in `@academorix/domain`; null goes back to the character
   * picked from their id. The server refuses anything off its allow-list (`invalid_argument`).
   */
  saveMyAvatar(
    input: Idempotent & { avatar: AvatarConfig | null },
  ): Promise<{ avatar: AvatarConfigWire | null }>;

  // tenant
  tenantContext(): Promise<TenantContext>;
  announcements(): Promise<readonly Announcement[]>;
  /**
   * The caller opened an announcement: leaves a read receipt (first read wins; staff who aren't
   * recipients get `recorded: false`). Feeds the announcement read rate (ANALYTICS.md).
   */
  markAnnouncementRead(id: Id<"announcement">): Promise<{ recorded: boolean }>;

  // schedule
  events(query: EventQuery): Promise<readonly EventSummary[]>;
  event(id: Id<"event">): Promise<EventDetail>;
  respondRsvp(
    input: Idempotent & {
      eventId: Id<"event">;
      athleteId: Id<"athlete">;
      status: RsvpStatus;
      note?: string;
      /** The invitation's `version` the screen showed; a stale one is `aborted` (reload). */
      expectedVersion?: number;
    },
  ): Promise<Rsvp>;
  chaseRsvps(input: Idempotent & { eventId: Id<"event"> }): Promise<{ chased: number }>;
  cancelEvent(
    input: Idempotent & { eventId: Id<"event">; reason: string },
  ): Promise<ScheduledEvent>;

  // coach
  coachToday(): Promise<CoachToday>;
  myTeams(): Promise<readonly TeamSummary[]>;
  team(id: Id<"team">): Promise<TeamDetail>;
  athlete(id: Id<"athlete">): Promise<AthleteDetail>;
  attendance(eventId: Id<"event">): Promise<AttendanceSheet>;
  /** The caller's registers today (a safety read: works while the academy is suspended). */
  myRegistersToday(): Promise<readonly TodayRegister[]>;
  saveAttendance(
    input: Idempotent & {
      eventId: Id<"event">;
      marks: readonly AttendanceMark[];
      version: number;
      submit: boolean;
    },
  ): Promise<AttendanceSheet>;
  /** Send a submitted register back for correction (head coach / manager); note required. */
  rejectAttendance(
    input: Idempotent & { eventId: Id<"event">; reason: string },
  ): Promise<AttendanceSheet>;
  /** Confirm + lock a submitted register (head coach / manager); a second call is a no-op. */
  lockAttendance(input: Idempotent & { eventId: Id<"event"> }): Promise<AttendanceSheet>;
  /**
   * Correct one mark on a submitted or confirmed register. The server decides who may
   * (`AttendanceSheet.canCorrect`); `reason` is required (3 to 280 characters) and audited.
   */
  correctAttendanceMark(
    input: Idempotent & {
      eventId: Id<"event">;
      athleteId: Id<"athlete">;
      status: AttendanceStatus;
      minutesLate?: number | null;
      reason: string;
    },
  ): Promise<AttendanceSheet>;
  /**
   * One athlete's mark; the offline queue's unit. `observedAt` is when the device took the mark
   * (ISO; omitted = now) and `sentAt` the device's clock when it sent it, so the server corrects
   * a fast or slow clock. The newest observation of an athlete stays: an offline mark that lost
   * (an older, different one, or one after the register was confirmed) is kept out of the
   * register and goes to the exceptions queue (spec 058 E.31) — the sync itself succeeds.
   */
  markAttendance(
    input: Idempotent & {
      eventId: Id<"event">;
      mark: AttendanceMark;
      observedAt?: string;
      sentAt?: string;
    },
  ): Promise<AttendanceSheet>;
  updateAttributes(
    input: Idempotent & { enrollmentId: Id<"enrollment">; values: AttributeValues },
  ): Promise<Enrollment>;

  // family
  family(): Promise<FamilyOverview>;
  invoices(query?: { status?: InvoiceStatus }): Promise<readonly Invoice[]>;
  invoice(id: Id<"invoice">): Promise<Invoice>;
  payInvoice(
    input: Idempotent & { invoiceId: Id<"invoice">; paymentMethodId: string },
  ): Promise<Invoice>;
  updateMembership(
    input: Idempotent & { membershipId: Id<"membership">; action: MembershipAction },
  ): Promise<Membership>;

  // console (academy staff: owner / admin / branch_manager / front_desk / finance)
  adminOverview(): Promise<AdminOverview>;
  adminAthletes(query?: AdminAthleteQuery): Promise<readonly AdminAthleteRow[]>;
  adminTeams(): Promise<readonly AdminTeamRow[]>;
  /** `payerUserId` narrows to one payer; the desk (`payments.record_desk`) must pass it. */
  adminInvoices(query?: {
    status?: InvoiceStatus;
    payerUserId?: Id<"user">;
  }): Promise<readonly AdminInvoiceRow[]>;
  /**
   * One invoice as the invoice list shows it (CN-21b): `finance.manage`, or the desk for an
   * invoice under a scope where it may take a payment; `not_found` outside the caller's scopes.
   */
  adminInvoice(id: Id<"invoice">): Promise<AdminInvoiceRow>;
  adminEvents(query: {
    from: string;
    to: string;
    teamId?: Id<"team">;
    /** Only this kind of session (the console's Matches page asks for `match`). */
    kind?: EventKind;
  }): Promise<readonly EventSummary[]>;
  adminStaff(): Promise<readonly AdminStaffRow[]>;

  // scheduling — agenda board, recurrence, conflict preview, ICS feeds, calendar sync.
  // Reads: console roles (board) / anyone signed in (feeds, sync). Writes: owner/admin/branch_manager.
  scheduleBoard(query: ScheduleBoardQuery): Promise<ScheduleBoard>;
  /** Live conflict check for a drag / resize. No writes. */
  previewSessionMove(input: SessionMoveInput): Promise<SessionMovePreview>;
  /**
   * Commits a move / resize; warnings need `acknowledgeWarnings`, blocking conflicts refuse.
   * `expectedVersion` is the session's `version` the editor saw: if someone moved or edited it
   * since, the answer is `aborted` (reload the board) and nothing is written or announced.
   */
  moveSession(
    input: Idempotent &
      SessionMoveInput & { acknowledgeWarnings: boolean; expectedVersion: number },
  ): Promise<SessionMoveResult>;
  cancelSession(input: Idempotent & SessionCancelInput): Promise<SessionMoveResult>;
  /** Review step of "New session": expands the recurrence and checks every occurrence. */
  previewSessionDraft(draft: SessionDraft): Promise<SessionDraftPreview>;
  createSessions(
    input: Idempotent & SessionDraft & { acknowledgeWarnings: boolean },
  ): Promise<SessionCreateResult>;
  calendarFeeds(): Promise<CalendarFeedList>;
  /** The token is in the returned URL only — it is never readable again. */
  createCalendarFeed(input: Idempotent & { owner: FeedOwner }): Promise<CalendarFeedCreated>;
  revokeCalendarFeed(input: Idempotent & { feedId: Id<"calendarFeed"> }): Promise<CalendarFeedView>;
  /** The public ICS endpoint (`GET /feeds/:id/:token.ics`) — no session; the token is the credential. */
  calendarFeedIcs(input: { feedId: Id<"calendarFeed">; token: string }): Promise<string>;
  calendarSync(): Promise<CalendarSyncState>;
  /** Simulated OAuth completion (the live adapter redirects to Google / Microsoft). */
  connectCalendar(
    input: Idempotent & {
      provider: CalendarProvider;
      /** Where the browser returns after consent (default `app`). */
      returnTo?: CalendarReturn;
    },
  ): Promise<CalendarSyncState>;
  disconnectCalendar(
    input: Idempotent & { linkId: Id<"calendarLink"> },
  ): Promise<CalendarSyncState>;
  setCalendarSyncPrefs(input: Idempotent & CalendarSyncPrefs): Promise<CalendarSyncState>;

  // console · structure & seasons (M1). Reads: any console role. Writes: owner/admin.
  adminStructure(): Promise<AdminStructure>;
  adminSeasons(): Promise<AdminSeasonList>;
  adminSeason(id: Id<"season">): Promise<AdminSeasonDetail>;
  adminRolloverPreview(query: {
    fromSeasonId: Id<"season">;
    toSeasonId: Id<"season">;
  }): Promise<RolloverPreview>;
  adminSports(): Promise<AdminSports>;
  createSeason(
    input: Idempotent &
      Omit<SeasonDraft, "organizationScopeId"> & { organizationScopeId?: Id<"scope"> },
  ): Promise<Season>;
  /** Moves a season along UPCOMING → ACTIVE → CLOSED → ARCHIVED; `failed_precondition` otherwise. */
  updateSeasonStatus(
    input: Idempotent & { seasonId: Id<"season">; status: SeasonStatus },
  ): Promise<Season>;
  /** Creates (no `windowId`) or edits a registration window. */
  upsertRegistrationWindow(
    input: Idempotent & {
      seasonId: Id<"season">;
      windowId?: Id<"window">;
      name: string;
      opensAt: string;
      closesAt: string;
      capacity: number | null;
      scope: WindowScope;
    },
  ): Promise<RegistrationWindow>;
  /** Creates (no `ruleId`) or edits an age rule; `cutoff` defaults to the season's. */
  upsertAgeRule(
    input: Idempotent & {
      seasonId: Id<"season">;
      ruleId?: Id<"ageRule">;
      ageGroup: string;
      cutoff?: IsoDate;
      minAge: number | null;
      maxAge: number;
    },
  ): Promise<AgeRule>;
  /** Creates next-season teams from the rollover plan (optionally a subset of it). */
  rolloverSeason(
    input: Idempotent & {
      fromSeasonId: Id<"season">;
      toSeasonId: Id<"season">;
      /** Source teams to roll; omitted = every `create` item in the plan. */
      teamIds?: readonly Id<"team">[];
    },
  ): Promise<RolloverResult>;
  /** `failed_precondition` when disabling a sport that still has active enrollments. */
  setSportEnabled(
    input: Idempotent & { sportKey: SportKey; enabled: boolean },
  ): Promise<TenantSport>;
  /** Replaces the sport's terminology overrides; `{}` restores the registry wording. */
  setSportTerminology(
    input: Idempotent & { sportKey: SportKey; terminology: Partial<Terminology> },
  ): Promise<TenantSport>;
  /** Sets the active attribute subset for new assessments; every key clears it. */
  setSportAttributes(
    input: Idempotent & { sportKey: SportKey; activeAttributeKeys: readonly string[] },
  ): Promise<TenantSport>;
  /**
   * The academy's custom fields (row 2.52b). Any member may read them (forms render them);
   * archived ones only with `includeArchived` (to label values stored under them).
   */
  customAttributes(query?: {
    entityType?: CustomAttributeEntity;
    includeArchived?: boolean;
  }): Promise<CustomAttributeList>;
  /** Adds a custom field; the key is fixed from here on. `structure.edit`. */
  createCustomAttribute(input: Idempotent & CustomAttributeDraft): Promise<CustomAttributeField>;
  /** Changes a field's label, type or rules; a change that could reject a stored value bumps `version`. */
  updateCustomAttribute(
    input: Idempotent & {
      id: Id<"customAttribute">;
      type?: CustomAttributeType;
      label?: CustomAttributeLabel;
      validation?: CustomAttributeValidation;
    },
  ): Promise<CustomAttributeField>;
  /** Hides a field from new forms (never deleted: stored values keep rendering). Idempotent. */
  archiveCustomAttribute(
    input: Idempotent & { id: Id<"customAttribute"> },
  ): Promise<CustomAttributeField>;
  /** Creates (no `scopeId`) or edits a branch. */
  upsertBranch(input: Idempotent & BranchDraft & { scopeId?: Id<"scope"> }): Promise<Branch>;
  /**
   * Onboarding "Structure" step in one call: branches, the school year and the template teams
   * (validated first, written in order server-side, replay-safe). Existing records are reused.
   */
  applyOnboardingStructure(
    input: Idempotent & OnboardingStructureInput,
  ): Promise<OnboardingStructureResult>;

  // athletes (M2). Reads: any console role (+ coaches/guardians/self on the mobile reads).
  // Writes: see ATHLETE_WRITE_ROLES / ATHLETE_STATUS_ROLES / TRANSFER_*_ROLES; guardians may
  // change their own consents + preferences and add document records for their children.
  /** Cursor-paginated athlete list (filters as `adminAthletes`). */
  adminAthletePage(query?: AdminAthleteQuery): Promise<Page<AdminAthleteRow>>;
  adminAthlete(id: Id<"athlete">): Promise<AdminAthleteDetail>;
  /** Career timeline, newest first — console, the athlete's coaches, guardians and the athlete. */
  athleteTimeline(id: Id<"athlete">): Promise<readonly TimelineEntry[]>;
  /** Transfers across the academy — the approval queue (`status: "open"` = requested + approved). */
  adminTransfers(query?: {
    status?: TransferStatus | "open";
    athleteId?: Id<"athlete">;
  }): Promise<readonly TransferView[]>;
  /** Create-flow step "Enrollment": age + documents + medical for a prospective placement. No writes. */
  adminEligibilityPreview(query: EligibilityPreviewQuery): Promise<EligibilityPreview>;
  /** Transfer-flow steps "To" / "What carries over": kind, defaults, eligibility and blockers. No writes. */
  adminTransferPreview(query: {
    enrollmentId: Id<"enrollment">;
    toTeamId: Id<"team">;
    effectiveOn: IsoDate;
  }): Promise<TransferPreview>;
  /**
   * The academy's membership (fee) plans: the create flow offers the active ones and the fee plans
   * screen manages all of them (`upsertPlan`). Staff who manage plans see inactive plans too.
   */
  adminPlans(): Promise<readonly FeePlan[]>;

  /**
   * The whole create flow in one atomic write: athlete + guardians (+ consents,
   * preferences) + document records + optional first enrollment + optional first
   * membership with its first invoice. `invalid_argument` carries per-field `details`.
   */
  createAthlete(
    input: Idempotent & AthleteDraft & { ageOverride?: boolean },
  ): Promise<CreateAthleteResult>;
  /**
   * Quick-add (spec 052): child name + DOB + one guardian email → athlete at the caller's home
   * scope, a `pending_claim` link and the family invite. Same checks as `createAthlete`.
   */
  quickAddAthlete(
    input: Idempotent & {
      athlete: { firstName: string; lastName: string; dateOfBirth: string; gender: string };
      guardian: { email: string; firstName?: string; lastName?: string; relationship?: string };
    },
  ): Promise<CreateAthleteResult>;
  /**
   * Edit the profile. Send only the fields that changed (a field left out is never written, the
   * medical note included) and the `Athlete.version` the form loaded: if someone else saved
   * since, the answer is `aborted` and nothing is written.
   */
  updateAthlete(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      patch: Partial<
        Pick<Athlete, "firstName" | "lastName" | "dateOfBirth" | "gender" | "medicalNotes">
      >;
      expectedVersion: number;
    },
  ): Promise<Athlete>;
  /**
   * An athlete's character avatar: preset ids checked by `parseAvatarConfig(…, "athlete")`;
   * null goes back to their default. Only the athlete's guardians and the athlete themself
   * (`permission_denied` for anyone else who can see them, `not_found` for anyone who cannot).
   */
  saveAthleteAvatar(
    input: Idempotent & { athleteId: Id<"athlete">; avatar: AvatarConfig | null },
  ): Promise<{ avatar: AvatarConfigWire | null }>;
  /** suspend / reactivate / archive; suspend + archive need a reason. Archive ends active enrollments. */
  setAthleteStatus(
    input: Idempotent & { athleteId: Id<"athlete">; action: AthleteStatusAction; reason?: string },
  ): Promise<Athlete>;
  /** Applies one action to many athletes; each athlete succeeds or fails on its own. */
  bulkUpdateAthletes(
    input: Idempotent & {
      athleteIds: readonly Id<"athlete">[];
      action:
        | { kind: "status"; action: AthleteStatusAction; reason?: string }
        | { kind: "enroll"; teamId: Id<"team"> };
    },
  ): Promise<BulkResult>;
  /**
   * `dryRun: true` → the validation report only; `false` → creates every valid row as a
   * background job (row 20.14): a small file finishes inside the request, a larger one answers
   * `queued: true` at once and the job reports progress in the notification centre.
   * `holdInvites` (J6): the guardians' links are created pending but no invite email goes out
   * until `sendHeldFamilyInvites`.
   */
  importAthletes(
    input: Idempotent & { csv: string; dryRun: boolean; holdInvites?: boolean },
  ): Promise<ImportResult>;
  /** `POST /people/guardians/import` — guardian CSV (row 12.28); dry run = the report only. */
  importGuardians(
    input: Idempotent & { csv: string; dryRun: boolean; holdInvites?: boolean },
  ): Promise<GuardianImportResult>;
  /** Links a guardian (existing user, or a new account by email) or edits an existing link. */
  upsertGuardianLink(input: Idempotent & GuardianLinkInput): Promise<GuardianView>;
  /** `failed_precondition` for the last guardian of a minor or a membership payer. */
  removeGuardianLink(
    input: Idempotent & { athleteId: Id<"athlete">; userId: Id<"user"> },
  ): Promise<{ removed: true }>;
  /** Suspend an active guardian link (custody change): the guardian loses access until reactivated. */
  suspendGuardianLink(
    input: Idempotent & { athleteId: Id<"athlete">; userId: Id<"user">; reason?: string },
  ): Promise<{ linkStatus: string }>;
  /** Bring a suspended guardian link back. */
  reactivateGuardianLink(
    input: Idempotent & { athleteId: Id<"athlete">; userId: Id<"user">; reason?: string },
  ): Promise<{ linkStatus: string }>;
  /**
   * The guardian's own decision. ACA-2584 (CTO ruling, FIG-88): staff can never record a consent
   * as if the guardian gave it, so a staff caller answers `people_consent_staff_cannot_record`;
   * staff put the guardian's signed paper form on file instead (`recordPaperConsentForm`).
   * `guardianUserId` may only name the caller themself.
   */
  setConsents(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      consents: Partial<Record<ConsentKind, boolean>>;
      guardianUserId?: Id<"user">;
    },
  ): Promise<GuardianView>;
  /** Communication channels + language for one guardian ↔ athlete link. */
  setGuardianPreferences(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      communication: CommunicationPrefs;
      guardianUserId?: Id<"user">;
    },
  ): Promise<GuardianView>;
  addDocument(
    input: Idempotent & DocumentDraft & { athleteId: Id<"athlete"> },
  ): Promise<DocumentView>;
  /** Editing a verified document clears its verification. */
  updateDocument(
    input: Idempotent & Partial<DocumentDraft> & { documentId: Id<"document"> },
  ): Promise<DocumentView>;
  verifyDocument(input: Idempotent & { documentId: Id<"document"> }): Promise<DocumentView>;
  /** Archive keeps the record in the history but out of eligibility, alerts and the review queue. */
  archiveDocument(
    input: Idempotent & { documentId: Id<"document">; archived: boolean },
  ): Promise<DocumentView>;
  /**
   * A new copy of an expired / rejected record: the old one is archived and points at it; attach
   * the scan to the returned record. A guardian for their child, or staff.
   */
  replaceDocument(
    input: Idempotent & Partial<DocumentDraft> & { documentId: Id<"document"> },
  ): Promise<DocumentView>;
  /** Staff, or the guardian who added it until it is verified. */
  deleteDocument(input: Idempotent & { documentId: Id<"document"> }): Promise<{ deleted: true }>;
  enrollAthlete(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      teamId: Id<"team">;
      squadRole?: SquadRole;
      jerseyNumber?: number | null;
      startedOn?: IsoDate;
      /** Owner/admin only: enroll outside the age group (playing up). */
      ageOverride?: boolean;
      /**
       * The academy's custom fields for the team's sport (row 2.52b), keyed by field key. Send it
       * from a form that shows the fields: required ones are enforced only then.
       */
      customAttributes?: Readonly<Record<string, CustomAttributeValue>>;
    },
  ): Promise<Enrollment>;
  /**
   * Sets the custom fields on an active enrollment (`athletes.enroll`). `values` carries every
   * live field the form shows; an absent or empty answer clears it. Coded sport values and
   * archived fields are kept.
   */
  setEnrollmentCustomAttributes(
    input: Idempotent & {
      enrollmentId: Id<"enrollment">;
      values: Readonly<Record<string, CustomAttributeValue>>;
    },
  ): Promise<Enrollment>;
  endEnrollment(
    input: Idempotent & {
      enrollmentId: Id<"enrollment">;
      reason: Exclude<EnrollmentEndReason, "transfer">;
      endedOn?: IsoDate;
    },
  ): Promise<Enrollment>;
  requestTransfer(
    input: Idempotent & {
      enrollmentId: Id<"enrollment">;
      toTeamId: Id<"team">;
      effectiveOn: IsoDate;
      reason: string;
      /** Defaults to `defaultCarryOver(kind)`. */
      carryOver?: Partial<TransferCarryOver>;
    },
  ): Promise<TransferView>;
  /** approve / reject (note required) / cancel. */
  decideTransfer(
    input: Idempotent & {
      transferId: Id<"transfer">;
      decision: "approve" | "reject" | "cancel";
      note?: string;
    },
  ): Promise<TransferView>;
  /** Closes the old enrollment and opens the new one; approved + effective date reached. */
  completeTransfer(input: Idempotent & { transferId: Id<"transfer"> }): Promise<TransferView>;
}

// --- console read models --------------------------------------------------------

/**
 * Roles with the whole academy console (web dashboard). The coach also opens the console,
 * but only for their teams (`console.access` without `console.workspace`): fixture reads
 * that serve coaches check `isTeamScopedConsoleRole` explicitly and scope to their teams.
 */
export const CONSOLE_ROLES = consoleRolesWith("console.workspace"); // @academorix/iam

export interface AdminOverview {
  kpis: {
    activeAthletes: number;
    activeTeams: number;
    /** Whole percent 0–100 over confirmed registers in the last 30 days. */
    attendanceRate30d: number | null;
    collectedThisMonth: Money;
    outstanding: Money;
    overdueCount: number;
    pendingRsvps: number;
    trialists: number;
  };
  /** Oldest first; 8 weeks. */
  attendanceByWeek: readonly { weekStart: IsoDate; rate: number | null }[];
  /** Oldest first; 6 months, `month` is `YYYY-MM`. */
  revenueByMonth: readonly { month: string; collected: Money; invoiced: Money }[];
  athletesBySport: readonly { sportKey: SportKey; athletes: number }[];
  today: readonly EventSummary[];
  recentPayments: readonly AdminInvoiceRow[];
}

export interface AdminAthleteQuery {
  q?: string;
  teamId?: Id<"team">;
  membership?: MembershipStatus;
  // --- M2 filters ---
  /** Default: everyone but archived athletes. `"all"` includes archived. */
  status?: AthleteStatus | "all";
  sportKey?: SportKey;
  branchScopeId?: Id<"scope">;
  eligibility?: EligibilityStatus;
  /** Only athletes with an expiring / expired document (`"any"` = either). */
  documentAlert?: "expiring" | "expired" | "any";
  /** `adminAthletePage` only: opaque cursor from the previous page. */
  cursor?: string;
  /** `adminAthletePage` only: 1–100, default 50. */
  limit?: number;
}

export interface AdminAthleteRow {
  athlete: Athlete;
  age: number;
  teams: readonly TeamRef[];
  guardians: readonly {
    name: string;
    phone: string | null;
    email: string;
    isPayer: boolean;
    // M2
    userId: Id<"user">;
    relationship: Relationship;
    isPrimary: boolean;
  }[];
  membershipStatus: MembershipStatus | null;
  attendanceRate: number | null;
  // --- M2 ---
  sports: readonly SportKey[];
  branches: readonly { scopeId: Id<"scope">; name: string }[];
  /** Worst eligibility across active placements; null when not placed. */
  eligibility: EligibilityStatus | null;
  documentAlerts: { expiring: number; expired: number; missing: number };
  openTransfer: { id: Id<"transfer">; status: TransferStatus; toTeamName: string } | null;
  // --- console grid (agent-athletes-console) ---
  /** Still owed across the athlete's open invoices (issued / part paid / overdue); null when nothing is owed. */
  balance: Money | null;
  /** Start date of the last confirmed session the athlete attended (present or late); null if none. */
  lastAttendedOn: IsoDate | null;
  /**
   * The athlete's next scheduled session across their active teams (ACA-2678); null when none is
   * scheduled or the schedule could not be read. `kind` is worded with the sport's terminology.
   */
  nextSession: {
    eventId: Id<"event">;
    title: string;
    kind: EventKind;
    startsAt: string;
    teamName: string;
  } | null;
  /**
   * How late the family is on fees (ACA-2678): whole days since the oldest overdue invoice's due day
   * and the late total (integer minor units). Null when nothing is late, when the caller may not see
   * family money (the server decides: `households.view` at the athlete's scope), or when commerce
   * could not answer.
   */
  feeLate: { daysLate: number; oldestDueOn: IsoDate; amount: Money } | null;
}

/** A cursor page (lists are cursor-paginated; `limit` ≤ 100). */
export interface Page<T> {
  items: readonly T[];
  nextCursor: string | null;
  /** Matches across all pages. */
  total: number;
}

export interface AdminTeamRow {
  team: Team;
  branchName: string;
  headCoach: string | null;
  athleteCount: number;
  attendanceRate: number | null;
  nextEvent: EventSummary | null;
}

export interface AdminInvoiceRow extends Invoice {
  athleteName: string;
  payerName: string;
  teamName: string | null;
  /** The academy's walk-in payer's invoice (a front-desk sale): shown as a walk-in sale, not as a customer's. */
  walkIn: boolean;
  /** The server's answer: this caller may void, credit or remind this invoice (hide the actions when false). */
  canDecide: boolean;
  /** New billing is paused at this academy (read-only or suspended): no reminder, void or credit goes out. */
  billingPaused: boolean;
}

export interface AdminStaffRow {
  staff: Staff;
  /** The member's character avatar (preset ids); absent / null = their default. */
  avatar?: AvatarConfigWire | null;
  /**
   * Their official photo's state here (never a file id or URL); "Photo needed" = `!hasApproved`.
   * Draw the photo with `useStaffPhoto(staff.userId)`.
   */
  officialPhoto?: { status: StaffPhotoStatus; hasApproved: boolean };
  /**
   * Credential status words per kind (background check, licence, first aid, safeguarding
   * training): words only, never a reference, issuer or date. Absent when safety didn't answer.
   */
  credentials?: readonly { kind: string; status: string }[];
  email: string;
  phone: string | null;
  teams: readonly (TeamRef & { role: CoachRole })[];
}

// --- console · structure & seasons (M1) ----------------------------------------------

/** Console roles that may change structure, seasons and the sport overlay. */
export const STRUCTURE_ADMIN_ROLES = consoleRolesWith("structure.edit"); // @academorix/iam

export interface StructureTeam {
  team: Team;
  seasonName: string;
  athleteCount: number;
  headCoach: string | null;
}

export interface StructureBranch {
  branch: Branch;
  path: string;
  region: Region;
  teamCount: number;
  /** Athletes on the branch's teams in its organization's active season. */
  athleteCount: number;
  /** Teams in active and upcoming seasons. */
  teams: readonly StructureTeam[];
}

export interface StructureOrganization {
  organization: Organization;
  path: string;
  activeSeason: Pick<Season, "id" | "name"> | null;
  branchCount: number;
  teamCount: number;
  athleteCount: number;
  branches: readonly StructureBranch[];
}

/** `GET /admin/structure` — organizations → branches → teams with counts. */
export interface AdminStructure {
  tenant: Pick<Tenant, "id" | "name" | "businessType" | "reportingCurrency">;
  /** Structural labels for the tenant's business type (§4). */
  terminology: StructureTerminology;
  regions: readonly (Region & { branchCount: number })[];
  organizations: readonly StructureOrganization[];
  canManage: boolean;
}

export interface SeasonTransitionOption {
  to: SeasonStatus;
  /** Null when allowed; otherwise why not (e.g. another season is still active). */
  blockedReason: string | null;
}

export interface AdminSeasonRow {
  season: Season;
  organizationName: string;
  teamCount: number;
  athleteCount: number;
  windowCount: number;
  /** The most permissive state across its windows (open > full > scheduled > closed); null = no windows. */
  registration: RegistrationState | null;
  transitions: readonly SeasonTransitionOption[];
}

export interface AdminSeasonList {
  seasons: readonly AdminSeasonRow[];
  organizations: readonly Pick<Organization, "scopeId" | "name" | "isDefault">[];
  canManage: boolean;
}

export interface AdminSeasonDetail extends AdminSeasonRow {
  windows: readonly (RegistrationWindow & { state: RegistrationState; scopeLabel: string })[];
  ageRules: readonly (AgeRule & {
    /** Athletes on the season's teams of this age group. */
    athletes: number;
    /** …of whom are eligible under the rule. */
    eligible: number;
  })[];
  teams: readonly { team: Team; branchName: string; athleteCount: number }[];
  /** Upcoming seasons of the same organization this season can roll into. */
  rolloverTargets: readonly Pick<Season, "id" | "name" | "startsOn">[];
  canManage: boolean;
}

export interface RolloverPreview {
  from: Pick<Season, "id" | "name">;
  to: Pick<Season, "id" | "name">;
  items: readonly (RolloverItem & { branchName: string; athletes: number })[];
}

export interface RolloverResult {
  created: readonly Team[];
  skipped: readonly RolloverItem[];
}

export interface AdminSportRow {
  sportKey: SportKey;
  name: string;
  capabilities: readonly Capability[];
  enabled: boolean;
  /** Registry wording. */
  defaults: Terminology;
  /** The tenant's overrides only. */
  overrides: Partial<Terminology>;
  /** What screens show: defaults with overrides applied. */
  terminology: Terminology;
  activeEnrollments: number;
  teamCount: number;
  branches: readonly string[];
  /** Why the sport can't be switched off right now, or null. */
  disableBlockedReason: string | null;
  /** The sport's attribute set, in registry order. */
  attributes: readonly { key: string; label: string; type: string; group: string }[];
  /** Keys new assessments show (every key when the academy keeps the whole set). */
  activeAttributeKeys: readonly string[];
}

export interface AdminSports {
  sports: readonly AdminSportRow[];
  canManage: boolean;
}

/** One academy-defined custom field (row 2.52b). */
export interface CustomAttributeField extends CustomAttributeDef {
  id: Id<"customAttribute">;
  updatedAt: string;
}

export interface CustomAttributeList {
  items: readonly CustomAttributeField[];
  /** `structure.edit`: may add, change and archive fields. */
  canManage: boolean;
}

// --- athletes (M2) --------------------------------------------------------------------

/** Console roles that may create and edit athletes, guardians, consents, documents and enrollments. */
export const ATHLETE_WRITE_ROLES = consoleRolesWith("athletes.create"); // @academorix/iam
/** Console roles that may suspend, reactivate and archive athletes. */
export const ATHLETE_STATUS_ROLES = consoleRolesWith("athletes.status"); // @academorix/iam
/** Console roles that may request a transfer. */
export const TRANSFER_REQUEST_ROLES = consoleRolesWith("transfers.request"); // @academorix/iam
/** Console roles that approve, reject and complete transfers (the approval gate, §9.1). */
export const TRANSFER_APPROVER_ROLES = consoleRolesWith("transfers.approve"); // @academorix/iam
/** Enrolling outside the age group (playing up) — owner/admin only. */
export const AGE_OVERRIDE_ROLES = consoleRolesWith("athletes.override_age"); // @academorix/iam

export type GuardianUser = Pick<User, "id" | "firstName" | "lastName" | "phone" | "email">;

export interface GuardianView extends GuardianLink {
  user: GuardianUser;
  /** Pays this athlete's live membership (D5). */
  isPayer: boolean;
  /** pending_claim | pending_confirmation | active | suspended (spec 052). */
  linkStatus: string;
}

export type ConsentSummary = Record<
  ConsentKind,
  EffectiveConsent & {
    byName: string | null;
    /**
     * ACA-2584: who stands behind the Consent Centre's answer. person (the guardian's own) | paper
     * ("Paper form on file", attested by staff) | paper_legacy (recorded by staff before the
     * ruling, no form attached). Absent: no decision.
     */
    basis?: ConsentBasis;
    /** R4: a migrated tick nobody's name was recorded with: "Recorded by the academy, not confirmed". */
    unattributed?: boolean;
    /** R2: a paper form received after a guardian's own no, waiting for the guardian to confirm. */
    pendingPaper?: boolean;
  }
>;

export interface DocumentView extends Omit<AthleteDocument, "number"> {
  typeLabel: string;
  /** "•••• 5678" — the full number never leaves the server. */
  numberMasked: string | null;
  status: DocumentStatus;
  /** Days until expiry (negative once expired); null without an expiry. */
  daysToExpiry: number | null;
  uploadedByName: string;
  verifiedByName: string | null;
  /** When it was archived; null while it counts. */
  archivedAt: string | null;
  /** The record that replaced this one; null while it is current. */
  replacedById: Id<"document"> | null;
  /** The caller may edit this record (staff; or the guardian who added it, until verified). */
  canEdit: boolean;
}

export interface PlacementEligibility {
  enrollmentId: Id<"enrollment">;
  team: TeamRef;
  seasonId: Id<"season">;
  seasonName: string;
  result: EligibilityResult;
}

export interface AthleteEligibility {
  /** Worst across active placements; null when not placed. */
  status: EligibilityStatus | null;
  /** From medical's `medical-status-changed` (people keeps it on the athlete). */
  medicalClearance: MedicalClearance;
  placements: readonly PlacementEligibility[];
}

export interface TransferView extends AthleteTransfer {
  athleteName: string;
  fromTeam: TeamRef;
  toTeam: TeamRef;
  fromBranchName: string;
  toBranchName: string;
  toSeasonName: string;
  requestedByName: string;
  decidedByName: string | null;
  /** The caller may approve / reject it now. */
  canDecide: boolean;
  /** The caller may complete it now; else `completeBlockedReason` says why (or null when not theirs to do). */
  canComplete: boolean;
  completeBlockedReason: string | null;
}

export interface StatusActionOption {
  action: AthleteStatusAction;
  /** Null when allowed (a reason may still be required — suspend / archive). */
  blockedReason: string | null;
  reasonRequired: boolean;
}

/** `GET /admin/athletes/:id` — the console athlete page. */
export interface AdminAthleteDetail {
  athlete: Athlete;
  age: number;
  /** The last lifecycle change, if any. */
  lastStatusChange: {
    action: AthleteStatusAction;
    reason: string | null;
    at: string;
    byName: string;
  } | null;
  /**
   * Who chose the athlete's character and when (ACA-3346); null while none is chosen and the
   * default cast character shows. Only the family chooses it. `byName` / `at` are null where
   * the server no longer knows them (a choice saved before it was recorded).
   */
  characterChoice: { byName: string | null; at: string | null } | null;
  statusActions: readonly StatusActionOption[];
  guardians: readonly GuardianView[];
  consents: ConsentSummary;
  documents: readonly DocumentView[];
  /** Every enrollment, active first then newest; ended ones carry `endReason` / `transferId`. */
  enrollments: readonly (Enrollment & { team: TeamRef; branchName: string; seasonName: string })[];
  transfers: readonly TransferView[];
  timeline: readonly TimelineEntry[];
  eligibility: AthleteEligibility;
  attendance: {
    rate: number | null;
    recent: readonly {
      eventId: Id<"event">;
      title: string;
      startsAt: string;
      teamName: string;
      status: AttendanceStatus | null;
    }[];
  };
  membership: {
    id: Id<"membership">;
    status: MembershipStatus;
    planName: string;
    payerUserId: Id<"user">;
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
    /** Owner, admin and the coaches of one of the athlete's teams: record an assessment. */
    assess: boolean;
  };
}

export interface EligibilityPreviewQuery {
  teamId: Id<"team">;
  /** A prospective athlete (create flow) … */
  dateOfBirth?: IsoDate;
  documents?: readonly Pick<DocumentDraft, "type" | "expiresOn">[];
  /** … or an existing one (their stored documents are merged with `documents`). */
  athleteId?: Id<"athlete">;
}

export interface EligibilityPreview {
  team: TeamRef & {
    branchName: string;
    seasonId: Id<"season">;
    seasonName: string;
    capacity: number;
    enrolled: number;
  };
  /** The age group the date of birth falls in for the team's season cut-off. */
  ageGroupForDob: string;
  result: EligibilityResult;
  /** Why enrolling would be refused (full, archived, duplicate, age), or null. Documents/medical never block. */
  enrollmentBlockedReason: string | null;
  /** True when the only blocker is age and the caller may override it. */
  canOverrideAge: boolean;
}

export interface TransferPreview {
  kind: TransferKind;
  from: { team: TeamRef; branchName: string; seasonName: string };
  to: { team: TeamRef; branchName: string; seasonName: string };
  /** Defaults for the "What carries over" step (branch moves leave per-branch data behind, D1). */
  carryOver: TransferCarryOver;
  eligibility: EligibilityResult;
  /** Why the request would be refused, or null. */
  blockedReason: string | null;
  /** Transfers always need approval by one of these roles. */
  approverRoles: readonly Role[];
  canRequest: boolean;
}

export interface CreateAthleteResult {
  athlete: Athlete;
  guardians: readonly GuardianView[];
  documents: readonly DocumentView[];
  enrollment: Enrollment | null;
  membership: Membership | null;
  /** The first invoice when a membership plan was chosen (issued today, due in 7 days). */
  invoice: Invoice | null;
}

export interface BulkResult {
  updated: readonly Id<"athlete">[];
  failed: readonly { athleteId: Id<"athlete">; reason: string }[];
}

export interface ImportResult extends ImportJobFields {
  report: ImportReport;
  dryRun: boolean;
  /** Athletes created inside the request (empty on a dry run or when the commit was queued). */
  created: readonly Id<"athlete">[];
  /** Rows not created, each with a reason safe to show; running the import again retries them. */
  failed: readonly { line: number; reason: string }[];
  /** Created, but the family invite or a notice did not all go out. */
  incomplete: readonly { line: number; reason: string }[];
}

/**
 * Guardian CSV import (row 12.28): the per-row report; `created` is empty on a dry run or when
 * the commit was queued (row 20.14).
 */
export interface GuardianImportResult extends ImportJobFields {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly {
    line: number;
    raw: Readonly<Record<string, string>>;
    errors: readonly { field: string; message: string }[];
    warnings: readonly string[];
  }[];
  /** `athleteId:userId` of each link made. */
  created: readonly string[];
  /** Rows not created, each with a reason safe to show. */
  failed: readonly { line: number; reason: string }[];
}

export interface GuardianLinkInput {
  athleteId: Id<"athlete">;
  /** An existing user, or a new guardian (an existing account with the same email is reused). */
  guardian: GuardianIdentity;
  relationship: Relationship;
  isPrimary?: boolean;
  /** 1 = first contact; the primary always stays 1. */
  order?: number;
  custodyNote?: string | null;
  canPickUp?: boolean;
  communication?: CommunicationPrefs;
  // No `consents` (ACA-2584): staff never record a guardian's consent; the server refuses any.
}

/** One person in the family's household, across all the caller's children. */
export interface HouseholdGuardian {
  user: GuardianUser;
  isYou: boolean;
  children: readonly {
    athleteId: Id<"athlete">;
    firstName: string;
    relationship: Relationship;
    isPrimary: boolean;
    isPayer: boolean;
    canPickUp: boolean;
  }[];
}
