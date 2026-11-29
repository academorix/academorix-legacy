import type { Id, Iso } from "../core/ids";
import type { SportKey } from "../sports/sports";

export type EventKind = "training" | "match" | "trial" | "private_session";
export type EventStatus = "scheduled" | "cancelled" | "completed";

/** A schedulable activity. Invitations and RSVPs hang off it regardless of kind. */
export interface ScheduledEvent {
  id: Id<"event">;
  kind: EventKind;
  status: EventStatus;
  teamId: Id<"team">;
  branchScopeId: Id<"scope">;
  sportKey: SportKey;
  title: string;
  startsAt: Iso;
  endsAt: Iso;
  /** Arrive-by time, if earlier than the start. */
  meetAt: Iso | null;
  venue: string;
  opponent: string | null;
  homeAway: "home" | "away" | null;
  notes: string | null;
  cancelReason: string | null;
  result: MatchResult | null;
}

export interface MatchResult {
  ours: number;
  theirs: number;
  outcome: "win" | "draw" | "loss";
}

export type RsvpStatus = "pending" | "confirmed" | "declined" | "cancelled";

export interface Rsvp {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  status: RsvpStatus;
  note: string | null;
  respondedBy: Id<"user"> | null;
  respondedAt: Iso | null;
  /** Optimistic-lock version: send it back as `expectedVersion` when answering. */
  version?: number;
}

/**
 * RSVP state machine: PENDING → CONFIRMED / DECLINED; CONFIRMED → CANCELLED (reason);
 * DECLINED → CONFIRMED (changed mind). Returns true when the transition is allowed.
 */
export function canTransitionRsvp(from: RsvpStatus, to: RsvpStatus): boolean {
  if (from === to) return false;
  switch (from) {
    case "pending":
      return to === "confirmed" || to === "declined";
    case "confirmed":
      return to === "cancelled" || to === "declined";
    case "declined":
      return to === "confirmed";
    case "cancelled":
      return to === "confirmed";
  }
}

export type AttendanceStatus = "present" | "absent" | "late" | "excused";
export type AttendanceMethod = "manual" | "qr" | "nfc" | "self";

export interface AttendanceMark {
  athleteId: Id<"athlete">;
  status: AttendanceStatus;
  method: AttendanceMethod;
  note: string | null;
}

export type SubmissionState = "draft" | "submitted" | "confirmed" | "rejected";

export interface AttendanceSheet {
  eventId: Id<"event">;
  state: SubmissionState;
  marks: readonly AttendanceMark[];
  submittedBy: Id<"staff"> | null;
  submittedAt: Iso | null;
  confirmedBy: Id<"staff"> | null;
  /** Sent back for correction (2.61): when and the reviewer's note; cleared on resubmit. */
  rejectedAt?: Iso | null;
  rejectReason?: string | null;
  /** The server's answer: may this caller confirm or send it back (head coach / manager). */
  canConfirm?: boolean;
  /** The server's answer: may this caller correct one mark after submit (head coach / manager). */
  canCorrect?: boolean;
  /** Optimistic-lock version; a stale save is rejected. */
  version: number;
  /**
   * The session (on the register read): what the register screen otherwise reads from the event,
   * so it works where scheduling is closed (a suspended academy).
   */
  session?: RegisterSession;
  /** The attendance settings the register screen needs (on the register read). */
  settings?: { defaultStatus: "rsvp" | "present" | "absent"; closeAfterHours: number };
}

export interface RegisterSession {
  eventId: Id<"event">;
  title: string;
  kind: string;
  status: string;
  startsAt: Iso;
  endsAt: Iso;
  venue: string;
  timeZone: string;
  teamId: Id<"team">;
  teamName: string;
}

/** One of the caller's registers today (`GET /attendance/today`, a safety read). */
export interface TodayRegister extends RegisterSession {
  registerId: Id<"event">;
  state: string;
  marked: number;
  canTake: boolean;
}

export interface RsvpSummary {
  confirmed: number;
  declined: number;
  pending: number;
  total: number;
}

export function summarizeRsvps(rsvps: readonly Pick<Rsvp, "status">[]): RsvpSummary {
  const s = { confirmed: 0, declined: 0, pending: 0, total: rsvps.length };
  for (const r of rsvps) {
    if (r.status === "confirmed") s.confirmed++;
    else if (r.status === "pending") s.pending++;
    else s.declined++;
  }
  return s;
}

export interface Announcement {
  id: Id<"announcement">;
  title: string;
  body: string;
  publishedAt: Iso;
  audience: string;
  author: string;
  pinned: boolean;
  /**
   * `sending` while it fans out in the background (ACA-2120), then `sent`; or
   * `sent_with_failures` when some recipients could not be reached (listed in the delivery log).
   */
  status?: "sending" | "sent" | "sent_with_failures";
  /** Delivery progress: staff who may send only (null / absent for everyone else). */
  progress?: AnnouncementProgress | null;
}

/** An announcement's delivery progress, read from the inbox rows and the delivery log. */
export interface AnnouncementProgress {
  /** Recipients resolved when it was sent. */
  recipients: number;
  /** Recipients handled so far. */
  handled: number;
  /** Channel sends delivered (inbox, push, email …). */
  delivered: number;
  /** Channel sends still queued (quiet hours, digest, retry). */
  pending: number;
  /** Channel sends that failed or bounced: each one is in the delivery log. */
  failed: number;
  /** Channels a recipient's preferences or the academy's set-up left out. */
  skipped: number;
}
