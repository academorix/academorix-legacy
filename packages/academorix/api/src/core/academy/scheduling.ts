import { consoleRolesWith } from "@academorix/iam";
/**
 * Scheduling read models and inputs (agenda board, recurrence, conflict preview,
 * resources, ICS feeds, staff calendar sync). The methods live on
 * `AcademorixClient` in `client.ts`; the shapes live here.
 */
import type {
  CalendarFeed,
  CalendarLink,
  CalendarProvider,
  Conflict,
  EditScope,
  EventKind,
  EventStatus,
  FeedOwner,
  FreeBusyBlock,
  GeoPoint,
  Id,
  Iso,
  LocalDateTime,
  RecurrenceDraft,
  RsvpSettings,
  RsvpSummary,
  SchedulingResource,
  SeasonCalendar,
  SportKey,
} from "@academorix/domain";

/** Console roles that change the schedule (move, resize, create, cancel). */
/** Derived from @academorix/iam (`events.manage`). */
export const SCHEDULE_ADMIN_ROLES = consoleRolesWith("events.manage");

export interface BoardSeriesRef {
  id: Id<"series">;
  /** The occurrence's original local start (RECURRENCE-ID). */
  key: LocalDateTime;
  /** "Weekly · Mon, Wed". */
  label: string;
  /** "Every week on Monday, Wednesday until December 20, 2026". */
  description: string;
  /** This occurrence differs from the rule (moved / cancelled). */
  isException: boolean;
}

/** One session on the agenda board. */
export interface BoardSession {
  eventId: Id<"event">;
  title: string;
  kind: EventKind;
  status: EventStatus;
  teamId: Id<"team">;
  teamName: string;
  sportKey: SportKey;
  branchScopeId: Id<"scope">;
  branchName: string;
  start: Iso;
  end: Iso;
  venue: string;
  resourceIds: readonly Id<"resource">[];
  coachStaffIds: readonly Id<"staff">[];
  rosterSize: number;
  rsvp: RsvpSummary;
  series: BoardSeriesRef | null;
  /** Current conflicts (blocking first). */
  conflicts: readonly Conflict[];
  /** Optimistic lock: a move sends it back as `expectedVersion`. */
  version: number;
  /** The caller may move / resize / cancel it (manage role, not started yet). */
  canEdit: boolean;
}

export interface ScheduleBoardQuery {
  from: Iso;
  to: Iso;
  branchScopeId?: Id<"scope">;
  teamId?: Id<"team">;
  coachStaffId?: Id<"staff">;
  resourceId?: Id<"resource">;
  /** Include coaches' synced free/busy blocks (console staff only). */
  includeBusy?: boolean;
}

export interface BoardCoach {
  staffId: Id<"staff">;
  name: string;
  sports: readonly SportKey[];
  /** Their resource lane, when they have one. */
  resourceId: Id<"resource"> | null;
  /** Has a connected calendar that shares free/busy. */
  syncsFreeBusy: boolean;
}

export interface BoardTeam {
  id: Id<"team">;
  name: string;
  sportKey: SportKey;
  branchScopeId: Id<"scope">;
  rosterSize: number;
  coachStaffIds: readonly Id<"staff">[];
}

/** `GET /schedule/board` — everything the console Schedule page renders. */
export interface ScheduleBoard {
  from: Iso;
  to: Iso;
  /** The academy's zone; the Agenda renders wall time in it. */
  timeZone: string;
  sessions: readonly BoardSession[];
  resources: readonly SchedulingResource[];
  coaches: readonly BoardCoach[];
  teams: readonly BoardTeam[];
  branches: readonly { scopeId: Id<"scope">; name: string; location?: GeoPoint | null }[];
  busy: readonly FreeBusyBlock[];
  season: SeasonCalendar | null;
  canManage: boolean;
}

export interface SessionMoveInput {
  eventId: Id<"event">;
  start: Iso;
  end: Iso;
  /** Move onto other resources (resource view lanes); omitted = keep. */
  resourceIds?: readonly Id<"resource">[];
  coachStaffIds?: readonly Id<"staff">[];
  /** For a series occurrence; default `this`. */
  scope?: EditScope;
}

/** `POST /schedule/move/preview` — no writes. */
export interface SessionMovePreview {
  eventId: Id<"event">;
  start: Iso;
  end: Iso;
  resourceIds: readonly Id<"resource">[];
  conflicts: readonly Conflict[];
  blocked: boolean;
  needsAcknowledgement: boolean;
  reason: string | null;
  /** Present for series occurrences: the scopes the edit prompt offers. */
  series: {
    id: Id<"series">;
    label: string;
    scopes: readonly EditScope[];
    hasHistory: boolean;
  } | null;
}

export interface SessionMoveResult {
  appliedScope: EditScope;
  /** Events changed by the edit (one for `this`). */
  changed: readonly Id<"event">[];
  created: readonly Id<"event">[];
  cancelled: readonly Id<"event">[];
}

export interface SessionCancelInput {
  eventId: Id<"event">;
  scope?: EditScope;
  reason: string;
}

/** The stepped "New session" flow's draft. */
export interface SessionDraft {
  teamId: Id<"team">;
  kind: EventKind;
  title: string;
  /** Local start of the first session (academy time). */
  startLocal: LocalDateTime;
  durationMinutes: number;
  resourceIds: readonly Id<"resource">[];
  coachStaffIds: readonly Id<"staff">[];
  /** null = a one-off. */
  recurrence: RecurrenceDraft | null;
  skipBreaks: boolean;
  rsvp: RsvpSettings;
  notes?: string | null;
}

export interface DraftOccurrencePreview {
  startLocal: LocalDateTime;
  start: Iso;
  end: Iso;
  status: "scheduled" | "skipped";
  reason: string | null;
  conflicts: readonly Conflict[];
}

/** `POST /schedule/sessions/preview` — the Review step. */
export interface SessionDraftPreview {
  /** Why the draft can't be saved as entered, or null. */
  invalid: string | null;
  recurrenceText: string | null;
  occurrences: readonly DraftOccurrencePreview[];
  scheduled: number;
  skipped: number;
  /** Occurrences with a blocking conflict. */
  blocked: number;
  /** Occurrences with warnings only. */
  warned: number;
}

export interface SessionCreateResult {
  seriesId: Id<"series"> | null;
  eventIds: readonly Id<"event">[];
  skipped: number;
}

// --- ICS feeds ------------------------------------------------------------------------

export interface CalendarFeedView extends CalendarFeed {
  ownerName: string;
  active: boolean;
}

export interface FeedOwnerOption {
  owner: FeedOwner;
  label: string;
  /** The caller already has an active feed for this owner. */
  feedId: Id<"calendarFeed"> | null;
}

export interface CalendarFeedList {
  feeds: readonly CalendarFeedView[];
  /** What the caller may subscribe to (family → household + each child; coach → self + teams; staff → teams). */
  options: readonly FeedOwnerOption[];
}

/** Returned once, at creation: the only time the token is visible. */
export interface CalendarFeedCreated {
  feed: CalendarFeedView;
  url: string;
  webcalUrl: string;
  googleUrl: string;
}

// --- staff calendar sync ---------------------------------------------------------------

export interface CalendarSyncState {
  links: readonly (CalendarLink & { staffName: string })[];
  /** Show connected coaches' busy blocks on the console agenda. */
  overlayEnabled: boolean;
  /** The caller is staff with a coach profile (may connect their own calendar). */
  canConnect: boolean;
  providers: readonly { provider: CalendarProvider; label: string; available: boolean }[];
  /**
   * Set by `connectCalendar` over http: the provider's consent page. Navigate / open it; the
   * connection completes server-side when the provider redirects back. The fixture completes
   * the grant at once and never sets it.
   */
  authorizeUrl?: string;
}

/**
 * Where the provider's consent page sends the browser back to (`connectCalendar` over http):
 * the mobile app's deep link (default) or the console's Settings → Calendar page. A name from
 * the backend's allow-list, never a URL.
 */
export type CalendarReturn = "app" | "console";

export interface CalendarSyncPrefs {
  overlayEnabled?: boolean;
  linkId?: Id<"calendarLink">;
  pushSessions?: boolean;
  readFreeBusy?: boolean;
}
