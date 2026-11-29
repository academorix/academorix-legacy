/**
 * Match Day (plan ai-full-scope §16): the match event log (competition), the role-shaped live view
 * and the per-role match reports a coach approves (assistant). Every endpoint answers not_found
 * while its flag is off (`match.eventLog`, `match.live`, `ai.match.reports`); screens hide on that.
 * Tenant and scope come from the session; the server shapes every answer for the caller's role.
 */

import type { Idempotent } from "../core/idempotency";

/** kickoff | goal | shot | substitution | card | injury_flag | period_end | full_time | note */
export type MatchEventKind =
  | "kickoff"
  | "goal"
  | "shot"
  | "substitution"
  | "card"
  | "injury_flag"
  | "period_end"
  | "full_time"
  | "note";

/** One entry of a fixture's match log, as staff see it (names joined on read). */
export interface MatchEvent {
  id: string;
  clientEventId: string;
  kind: MatchEventKind | (string & {});
  minute: number;
  period: number;
  side: "ours" | "theirs" | (string & {}) | null;
  athleteId: string | null;
  athleteName: string | null;
  assistAthleteId: string | null;
  assistName: string | null;
  inAthleteId: string | null;
  inName: string | null;
  outAthleteId: string | null;
  outName: string | null;
  card: "yellow" | "red" | (string & {}) | null;
  onPitch: readonly string[];
  /** The coach's note (staff only; null for everyone else). */
  noteText: string | null;
  recordedAt: string;
  voidedAt: string | null;
}

/** One tap from the coach's device (ids only; `clientEventId` made on the device). */
export interface MatchEventInput {
  clientEventId: string;
  kind: MatchEventKind;
  minute: number;
  period: number;
  side?: "ours" | "theirs" | null;
  athleteId?: string | null;
  assistAthleteId?: string | null;
  inAthleteId?: string | null;
  outAthleteId?: string | null;
  card?: "yellow" | "red" | null;
  onPitch?: readonly string[];
  noteText?: string | null;
  recordedAt?: string | null;
}

export interface MatchStateView {
  ours: number;
  theirs: number;
  /** not_started | live | break | full_time */
  phase: "not_started" | "live" | "break" | "full_time" | (string & {});
  period: number;
  minute: number;
}

export interface MatchLog {
  fixtureId: string;
  events: readonly MatchEvent[];
  state: MatchStateView;
  version: number;
  confirmed: boolean;
  canRecord: boolean;
  canConfirm: boolean;
}

export interface MatchSyncResult extends MatchLog {
  /** clientEventIds the server holds now: drop them from the device's queue. */
  accepted: readonly string[];
}

export interface FairMinutesRowView {
  athleteId: string;
  name: string | null;
  minutes: number;
  target: number;
  short: number;
  atRisk: boolean;
  onPitch: boolean;
}

export interface FairMinutesView {
  target: number;
  met: number;
  rows: readonly FairMinutesRowView[];
  behind: readonly string[];
  suggestion: { inAthleteId: string; outAthleteId: string } | null;
}

/** The role-shaped live view: staff full; families score, minute and their own child; medical injuries. */
export interface MatchLiveView {
  fixtureId: string;
  role: "staff" | "family" | "medical" | (string & {});
  teamName: string;
  /** Staff only; families never get the other side's name. */
  opponent: string | null;
  state: MatchStateView;
  goals: readonly {
    side: string;
    minute: number;
    period: number;
    athleteId: string | null;
    name: string | null;
  }[];
  children: readonly {
    athleteId: string;
    name: string | null;
    onPitch: boolean;
    minutes: number;
    goals: number;
  }[];
  injuries: readonly { athleteId: string; name: string | null; minute: number; period: number }[];
  events: readonly MatchEvent[];
  fairMinutes: FairMinutesView | null;
}

export interface MatchReport {
  id: string;
  fixtureId: string;
  teamName: string;
  role: "coach" | "guardian" | "athlete" | "owner" | (string & {});
  subjectAthleteId: string | null;
  locale: string;
  body: string;
  status: "draft" | "approved" | "discarded" | (string & {});
  /** Always true: show the AI-generated label. */
  aiGenerated: boolean;
  createdAt: string;
  approvedAt: string | null;
}

export interface MatchReports {
  reports: readonly MatchReport[];
  /** Medical staff only: the match's injury flags to follow up (no AI). */
  injuryFollowUp: readonly { athleteId: string; name: string | null; minute: number }[];
  canApprove: boolean;
  remaining: number;
}

export interface SyncMatchEventsInput extends Idempotent {
  fixtureId: string;
  events: readonly MatchEventInput[];
}

export interface MatchApi {
  /** Batch from the coach's device; idempotent on each event's clientEventId (`match.eventLog`). */
  syncMatchEvents(input: SyncMatchEventsInput): Promise<MatchSyncResult>;
  /** The fixture's log (the team's staff and scorers). */
  matchEventLog(fixtureId: string): Promise<MatchLog>;
  /** Void a mistaken tap; the score follows. */
  voidMatchEvent(input: Idempotent & { fixtureId: string; eventId: string }): Promise<MatchLog>;
  /** Full time into the fixture's result, once (version lock). */
  confirmFullTime(input: Idempotent & { fixtureId: string; version: number }): Promise<MatchLog>;
  /** The role-shaped live view (`match.live`). */
  matchLive(fixtureId: string): Promise<MatchLiveView>;
  /** After the confirmed full time: the per-role AI drafts (`ai.match.reports`, the team's coaches). */
  generateMatchReports(
    input: Idempotent & { fixtureId: string; locale: string; familyLocales?: readonly string[] },
  ): Promise<MatchReports>;
  /** Staff: a fixture's drafts or (no fixture) the approval queue; families: approved reports. */
  matchReports(q?: { fixtureId?: string }): Promise<MatchReports>;
  /** A coach approves (may edit the text); families get "report ready" without a child's name. */
  approveMatchReport(
    input: Idempotent & { id: string; body?: string | null },
  ): Promise<MatchReport>;
  discardMatchReport(input: Idempotent & { id: string }): Promise<MatchReport>;
}
