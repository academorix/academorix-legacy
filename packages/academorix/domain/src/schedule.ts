import type { Id, Iso } from "./ids";
import type { SportKey } from "./sports";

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
  /** Server suggestion (RSVP / academy default) not saved yet — not a coach's mark. */
  prefilled?: boolean;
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
  /** Optimistic-lock version; a stale save is rejected. */
  version: number;
  /** Save only: athletes whose marks were not saved because they left the roster. */
  skipped?: readonly Id<"athlete">[];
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
}
