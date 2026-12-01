/*
 * Wire types for scheduling, field-for-field with the @academorix/api / @academorix/domain
 * contract (branded ids and literal unions widen to string). `platform/service-kit/__tests__/contracts.test.ts` checks
 * the contract still fits these.
 */

export interface ConflictWire {
  kind: string;
  severity: string;
  message: string;
  withSlotId?: string;
  resourceId?: string;
  staffId?: string;
  athleteIds?: string[];
}

export interface GeoPointWire {
  lat: number;
  lng: number;
}

export interface ResourceWire {
  id: string;
  kind: string;
  name: string;
  branchScopeId: string;
  parentId: string | null;
  capacity: number | null;
  shared: boolean;
  staffId: string | null;
  sportKeys: string[];
  order: number;
  location?: GeoPointWire | null;
}

export interface CalendarBreakWire {
  id: string;
  kind: string;
  name: string;
  startsOn: string;
  endsOn: string;
  closed: boolean;
}

export interface SeasonCalendarWire {
  seasonId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  timeZone: string;
  breaks: CalendarBreakWire[];
}

export interface RsvpSummaryWire {
  confirmed: number;
  declined: number;
  pending: number;
  total: number;
}

export interface BoardSeriesRefWire {
  id: string;
  key: string;
  label: string;
  description: string;
  isException: boolean;
}

export interface BoardSessionWire {
  eventId: string;
  title: string;
  kind: string;
  status: string;
  teamId: string;
  teamName: string;
  sportKey: string;
  branchScopeId: string;
  branchName: string;
  start: string;
  end: string;
  venue: string;
  resourceIds: string[];
  coachStaffIds: string[];
  rosterSize: number;
  rsvp: RsvpSummaryWire;
  series: BoardSeriesRefWire | null;
  conflicts: ConflictWire[];
  canEdit: boolean;
  /** Optimistic lock for move / resize. */
  version: number;
}

export interface FreeBusyBlockWire {
  staffId: string;
  start: string;
  end: string;
  provider: string;
}

export interface BoardTeamWire {
  id: string;
  name: string;
  sportKey: string;
  branchScopeId: string;
  rosterSize: number;
  coachStaffIds: string[];
}

export interface ScheduleBoardWire {
  from: string;
  to: string;
  timeZone: string;
  sessions: BoardSessionWire[];
  resources: ResourceWire[];
  coaches: BoardCoachWire[];
  teams: BoardTeamWire[];
  branches: BoardBranchWire[];
  busy: FreeBusyBlockWire[];
  season: SeasonCalendarWire | null;
  canManage: boolean;
}

export interface SessionMovePreviewWire {
  eventId: string;
  start: string;
  end: string;
  resourceIds: string[];
  conflicts: ConflictWire[];
  blocked: boolean;
  needsAcknowledgement: boolean;
  reason: string | null;
  series: { id: string; label: string; scopes: string[]; hasHistory: boolean } | null;
}

export interface SessionMoveResultWire {
  appliedScope: string;
  changed: string[];
  created: string[];
  cancelled: string[];
}

export interface RecurrenceDraftWire {
  frequency: "daily" | "weekly" | "monthly";
  interval: number;
  weekdays: ("MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU")[];
  until: string | null;
  count: number | null;
}

export interface RsvpSettingsWire {
  required: boolean;
  opensDaysBefore: number;
  closesHoursBefore: number;
  reminderHoursBefore: number | null;
}

export interface SessionDraftWire {
  teamId: string;
  kind: "training" | "match" | "trial" | "private_session";
  title: string;
  startLocal: string;
  durationMinutes: number;
  resourceIds: string[];
  coachStaffIds: string[];
  recurrence: RecurrenceDraftWire | null;
  skipBreaks: boolean;
  rsvp: RsvpSettingsWire;
  notes?: string | null;
}

export interface DraftOccurrencePreviewWire {
  startLocal: string;
  start: string;
  end: string;
  status: string;
  reason: string | null;
  conflicts: ConflictWire[];
}

export interface SessionDraftPreviewWire {
  invalid: string | null;
  recurrenceText: string | null;
  occurrences: DraftOccurrencePreviewWire[];
  scheduled: number;
  skipped: number;
  blocked: number;
  warned: number;
}

export interface SessionCreateResultWire {
  seriesId: string | null;
  eventIds: string[];
  skipped: number;
}

export interface ScheduledEventWire {
  id: string;
  kind: string;
  status: string;
  teamId: string;
  branchScopeId: string;
  sportKey: string;
  title: string;
  startsAt: string;
  endsAt: string;
  meetAt: string | null;
  venue: string;
  opponent: string | null;
  homeAway: string | null;
  notes: string | null;
  cancelReason: string | null;
  result: { ours: number; theirs: number; outcome: string } | null;
  /** Coach Studio attachments (studio ids), when set. */
  sessionPlanId?: string | null;
  lineupId?: string | null;
}

export interface RsvpWire {
  eventId: string;
  athleteId: string;
  status: string;
  note: string | null;
  respondedBy: string | null;
  respondedAt: string | null;
  /** Optimistic lock: pass it back as `expectedVersion`. */
  version: number;
}

export interface TeamRefWire {
  id: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
}

/** A coach on a session / team — the apps' `Staff & { role }`. */
export interface CoachWire {
  id: string;
  userId: string;
  displayName: string;
  title: string;
  avatarUrl: string | null;
  sports: string[];
  /** head_coach | assistant */
  role: string;
}

export interface BoardCoachWire {
  staffId: string;
  name: string;
  sports: string[];
  resourceId: string | null;
  syncsFreeBusy: boolean;
}

export interface BoardBranchWire {
  scopeId: string;
  name: string;
  location?: GeoPointWire | null;
}

export interface EventSummaryWire {
  event: ScheduledEventWire;
  team: TeamRefWire;
  branchName: string;
  rsvp: RsvpSummaryWire;
  /** The caller's own children's (or own) RSVPs. */
  mine: (RsvpWire & {
    athlete: { id: string; firstName: string; lastName: string; photoUrl: string | null };
  })[];
  recurrence: { seriesId: string; label: string } | null;
  /** Staff only (families never see conflicts). */
  conflicts?: ConflictWire[];
}

/** A session's picture (ACA-706): the derived copy, signed for this read (5 min). */
export interface EventPictureWire {
  /** fil_… */
  fileId: string;
  /** null while the scan runs or the derived copy isn't made yet. */
  url: string | null;
  expiresAt: string | null;
}

/** A venue's picture (ACA-706): the derived copy, signed for this read, with the venue it shows. */
export interface VenuePictureWire extends EventPictureWire {
  /** res_… of the venue. */
  resourceId: string;
  venueName: string;
}

export interface EventDetailWire extends EventSummaryWire {
  /** The team's coaches, head coach first. */
  coaches: CoachWire[];
  rsvps: (RsvpWire & {
    athlete: { id: string; firstName: string; lastName: string; photoUrl: string | null };
  })[];
  canManage: boolean;
  lastChasedAt: string | null;
  resourceIds: string[];
  coachStaffIds: string[];
  version: number;
  /** The session's picture (ACA-706), for everyone who may see the session; null = none. */
  picture: EventPictureWire | null;
  /** The picture of the venue the session is held at (ACA-706); null = none. */
  venuePicture: VenuePictureWire | null;
}

export interface CalendarFeedWire {
  id: string;
  owner: { kind: string; userId?: string; athleteId?: string; staffId?: string; teamId?: string };
  label: string;
  createdAt: string;
  createdBy: string;
  revokedAt: string | null;
  tokenHint: string;
  lastFetchedAt: string | null;
  ownerName: string;
  active: boolean;
  /**
   * Fetched on its old path-form URL in the last 30 days (trace leak f2): "Update your calendar
   * link" before 2027-01-31, when the old form stops.
   */
  oldLink?: boolean;
}

export interface CalendarFeedListWire {
  feeds: CalendarFeedWire[];
  options: { owner: CalendarFeedWire["owner"]; label: string; feedId: string | null }[];
}

export interface CalendarFeedCreatedWire {
  feed: CalendarFeedWire;
  url: string;
  webcalUrl: string;
  googleUrl: string;
}

export type FeedOwnerWire =
  | { kind: "family"; userId: string }
  | { kind: "athlete"; athleteId: string }
  | { kind: "coach"; staffId: string }
  | { kind: "team"; teamId: string };
