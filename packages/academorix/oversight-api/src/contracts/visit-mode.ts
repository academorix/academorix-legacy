import type {
  AcademyRef,
  AgeBand,
  ClockTime,
  Idempotent,
  IsoDateTime,
  OfficialRef,
  Page,
  PageQuery,
  Revisioned,
} from "./common";
import type { DevicePlace, ProofStamp } from "./presence";
import type { VisitKind } from "./visit-kinds";

/*
 * INSPECTIONS domain, visit mode, the timeline, time accounting, "+ Add" incidents, the office's
 * review of visits and the authority's rules for visits (INSPECTION-END-TO-END.md sections 5, 7, 9;
 * OVERSIGHT-INSPECTION-IMPACT.md sections 3.5, 3.6 and 3.9).
 *
 * - **Visit mode** is the app's: from Start to Close it shows only the visit. The server cannot
 *   freeze a phone; it keeps what the app tells it (events with the device's own sequence number,
 *   deduplicated by `(device, seq)`) and what a pause and a request for help say.
 * - **Time is taken by the app, never typed.** The inspector reads only the time on site
 *   (`getVisitTime`, with the retention in words); the timeline and the analysis are for the
 *   office (`can.reviewVisits`) and are kept `timeAccountingMonths` months (owner question 10, assumed).
 * - An **incident** is structured on purpose (a name cannot be recognised in text): kind, what was
 *   done, who by role, an age band, when and where. A worry about a child's safety stores only the
 *   fact and time of the report and no text at all: the authority holds the fact, the case goes to
 *   the channel the law names.
 */

export type VisitEventKind =
  | "section_opened"
  | "answer_given"
  | "answer_changed"
  | "evidence_added"
  | "pause"
  | "resume"
  | "app_left"
  | "app_returned"
  | "help_requested";

export interface VisitEventInput {
  /** The device's own sequence number, one more than the last. */
  seq: number;
  /** The device's time of the event. */
  at: IsoDateTime;
  kind: VisitEventKind;
  /** A section key or an item key. Never a person. */
  ref?: string;
}

export interface RecordVisitEventsInput extends Idempotent {
  inspectionId: string;
  /** The bound device the events come from (`BoundDevice.id`); the caller's only one when absent. */
  deviceId?: string;
  events: readonly VisitEventInput[];
}

export interface RecordVisitEventsResult {
  accepted: number;
  /** Events already stored for `(device, seq)`: ignored, not an error. */
  duplicates: number;
  lastSeq: number;
}

export type PauseReason = "incident" | "break" | "office_call" | "other";

export interface PauseVisitInput extends Idempotent {
  inspectionId: string;
  reason: PauseReason;
}

export interface ResumeVisitInput extends Idempotent {
  inspectionId: string;
}

export interface VisitModeState {
  inspectionId: string;
  mode: "not_started" | "active" | "paused" | "closed";
  since?: IsoDateTime;
  pauseReason?: PauseReason;
  /** On-site seconds, not counting a pause. */
  onSiteSeconds: number;
}

export interface RequestHelpInput extends Idempotent {
  inspectionId: string;
  /** Where the inspector is at this moment; the supervisor sees it, nobody else. */
  place?: DevicePlace;
}

export interface HelpRequest {
  id: string;
  inspectionId: string;
  at: IsoDateTime;
  supervisorTold: boolean;
  placeShared: boolean;
  /** The visit stops, with the reason on its record. */
  visitStopped: boolean;
}

export type ReviewFlag =
  | "off_site_start"
  | "fast_answers"
  | "evidence_missing"
  | "tamper_signal"
  | "long_out_of_app"
  | "random_sample";

export interface TimelineEntry {
  seq: number;
  /** The device's time. */
  at: IsoDateTime;
  /** The server's time when it arrived. */
  receivedAt: IsoDateTime;
  kind: VisitEventKind;
  ref?: string;
}

export interface VisitTimeline {
  inspectionId: string;
  academy: AcademyRef;
  inspector: OfficialRef;
  visitKind: VisitKind;
  entries: readonly TimelineEntry[];
  stamps: readonly ProofStamp[];
  pauses: readonly { from: IsoDateTime; to?: IsoDateTime; reason: PauseReason }[];
  outOfApp: readonly { from: IsoDateTime; to?: IsoDateTime; seconds: number }[];
  analysis: {
    answers: number;
    /** Answers given in under three seconds with no evidence. */
    fastAnswers: number;
    medianSecondsPerAnswer: number | null;
    outOfAppSeconds: number;
    onSiteSeconds: number;
  };
  flags: readonly ReviewFlag[];
}

/** What the inspector reads about their own visit: the time on site, and what the app keeps, in words. */
export interface VisitTime {
  inspectionId: string;
  startedAt?: ClockTime;
  endedAt?: ClockTime;
  onSiteSeconds: number;
  paused: boolean;
  /** The inspector is told what is kept and for how long (owner question 10, assumed: twelve months). */
  timeAccounting: { retentionMonths: number; keptForReview: true };
}

export interface PackTiming {
  packId: string;
  visitKind: VisitKind | null;
  items: number;
  /** The usual minutes visits of the pack take. */
  usualMinutes: number;
  visits: number;
}

export interface PackTimings {
  timings: readonly PackTiming[];
  /** The default a visit with no timing yet is planned with. */
  defaultMinutes: number;
}

/* ------------------------------------------------------------------ incidents */

export type IncidentKind =
  | "injury"
  | "fight"
  | "immediate_danger"
  | "child_safety_worry"
  | "threat_to_inspector";

/** Who was involved, by role. A child is only ever "athlete", with an age band: never a name or a picture. */
export type InvolvedRole = "coach" | "staff" | "athlete" | "parent" | "visitor" | "unknown";

export type IncidentAction =
  | "first_aid_given"
  | "emergency_called"
  | "activity_stopped"
  | "area_cleared"
  | "academy_told"
  | "left_the_place"
  | "nothing_needed";

export type IncidentPlace =
  | "pitch"
  | "pool"
  | "hall"
  | "changing_area"
  | "entrance"
  | "car_park"
  | "other";

export interface ReportIncidentInput extends Idempotent {
  inspectionId: string;
  kind: IncidentKind;
  actionTaken: readonly IncidentAction[];
  involved: readonly InvolvedRole[];
  /** Only with an `athlete`. */
  ageBand?: AgeBand;
  /**
   * A published group key only: `u` and the age (`u10`), `mixed` or `adult`. Never free text, so
   * no field here can carry a child's name; anything else is `invalid_argument`.
   */
  groupKey?: string;
  at: IsoDateTime;
  where: IncidentPlace;
  /** Up to 300 characters, never a person; **not accepted** for `child_safety_worry`. */
  note?: string;
  /** `child_safety_worry`: the report the law asks for was made (the fact only). */
  statutoryReportMade?: boolean;
}

export interface ImmediateMeasure {
  state: "waiting_duty_officer" | "in_force" | "confirmed" | "lifted";
  endsAt?: IsoDateTime;
  secondPersonDueBy?: IsoDateTime;
}

export interface IncidentRecord {
  incidentId: string;
  inspectionId: string;
  kind: IncidentKind;
  at: IsoDateTime;
  /** An immediate danger alerts the duty officer at once. */
  dutyOfficerAlerted: boolean;
  measure?: ImmediateMeasure;
  /** A worry about a child: only that the report was made, by whom and when. */
  statutoryReport?: { recorded: boolean; by?: OfficialRef; at?: IsoDateTime };
}

/* ------------------------------------------------------------------ rules of the authority */

/** The authority's settings for visits. The values are the authority's own; the defaults are the design lane's recommendation. */
export interface VisitRules extends Revisioned {
  revision: string;
  /** The presence lock: `on` refuses a start that is not at the place (owner question 1, behind a flag). */
  presenceLock: "on" | "off";
  /** Metres beyond a branch's outline that still count as at the place (default 150). */
  placeMarginMeters: number;
  /** Attempts at one academy before a notice goes out. */
  attemptsBeforeNotice: number;
  /** The share of clean visits the office reviews, in a hundred (default 10). */
  reviewSamplePct: number;
  /** Days within which the academy is told a mystery visit took place. */
  mysteryRevealDays: number;
  /** The most visits one inspector makes to one academy in a row (default 2). */
  maxVisitsPerInspectorInARow: number;
  /** Days within which a report goes to the academy. */
  reportDays: number;
  /** Minutes a mystery visit's checklist may be answered after leaving. */
  mysteryChecklistMinutes: number;
  /** Months the time accounting is kept in detail. */
  timeAccountingMonths: number;
  canEdit: boolean;
}

/** What each number of `VisitRules` may be (the server refuses a number outside it with `invalid_argument` at the field). */
export const VISIT_RULES_LIMITS = {
  placeMarginMeters: { min: 20, max: 1000 },
  attemptsBeforeNotice: { min: 1, max: 10 },
  reviewSamplePct: { min: 0, max: 100 },
  mysteryRevealDays: { min: 1, max: 90 },
  maxVisitsPerInspectorInARow: { min: 1, max: 10 },
  reportDays: { min: 1, max: 60 },
} as const;

export interface SaveVisitRulesInput extends Idempotent, Revisioned {
  presenceLock?: VisitRules["presenceLock"];
  placeMarginMeters?: number;
  attemptsBeforeNotice?: number;
  reviewSamplePct?: number;
  mysteryRevealDays?: number;
  maxVisitsPerInspectorInARow?: number;
  reportDays?: number;
}

/* ------------------------------------------------------------------ review of visits */

export type VisitReviewState = "waiting" | "decided";
export type VisitReviewDecision = "accepted" | "needs_follow_up" | "escalated";

/** A closed visit the office looks at. The flags never reach the academy. */
export interface VisitReview {
  id: string;
  inspectionId: string;
  academy: AcademyRef;
  inspector: OfficialRef;
  closedAt: IsoDateTime;
  /** Flagged visits come first; `random_sample` is a clean visit picked to be checked too. */
  flags: readonly ReviewFlag[];
  state: VisitReviewState;
  decision?: VisitReviewDecision;
  decidedBy?: OfficialRef;
  decidedAt?: IsoDateTime;
}

export interface ListVisitReviewsQuery extends PageQuery {
  state?: VisitReviewState;
  flag?: ReviewFlag;
}

export interface DecideVisitReviewInput extends Idempotent {
  reviewId: string;
  decision: VisitReviewDecision;
  /** 10 to 500 characters when the decision is not `accepted`; never a person. */
  reason?: string;
}

export interface VisitModeApi {
  /**
   * Events of visit mode, in batch, deduplicated by `(device, seq)`. A write the app sends from its
   * outbox. `failed_precondition` with reason `not_started` or `visit_closed`.
   */
  recordVisitEvents(input: RecordVisitEventsInput): Promise<RecordVisitEventsResult>;
  /** Pauses the visit with a reason: the on-site clock stops. `failed_precondition` `already_paused`. */
  pauseVisit(input: PauseVisitInput): Promise<VisitModeState>;
  /** Resumes a paused visit. `failed_precondition` `not_paused`. */
  resumeVisit(input: ResumeVisitInput): Promise<VisitModeState>;
  /** "I need help": the supervisor sees the place at that moment and the visit stops with the reason. */
  requestHelp(input: RequestHelpInput): Promise<HelpRequest>;
  /** The visit's timeline and analysis. Needs `can.reviewVisits`; never the academy. */
  getVisitTimeline(query: { inspectionId: string }): Promise<VisitTimeline>;
  /** The visit's own inspector: the time on site only, and what is kept in words. */
  getVisitTime(query: { inspectionId: string }): Promise<VisitTime>;
  /** The usual time of each pack, which makes the day's routes realistic. */
  getPackTimings(): Promise<PackTimings>;
  /**
   * Something that happens during the visit. Structured: no name, no picture. An immediate danger
   * alerts the duty officer; a worry about a child stores the fact and the time of the report.
   * `invalid_argument` at `note` for a note on a child-safety worry or one that holds a person.
   */
  reportIncident(input: ReportIncidentInput): Promise<IncidentRecord>;
  /** The authority's rules for visits. */
  getVisitRules(): Promise<VisitRules>;
  /** Changes them. Needs `can.manageSettings`; `stale_revision` for an older view. */
  saveVisitRules(input: SaveVisitRulesInput): Promise<VisitRules>;
  /** Closed visits to review, flagged ones first. Needs `can.reviewVisits`. */
  listVisitReviews(query?: ListVisitReviewsQuery): Promise<Page<VisitReview>>;
  /** Decides a review. Needs `can.reviewVisits`. */
  decideVisitReview(input: DecideVisitReviewInput): Promise<VisitReview>;
}
