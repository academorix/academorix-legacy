/*
 * Match Day (plan ai-full-scope §16): one offline-first match event log is the source of truth.
 * The score, each player's minutes, the result entered at full time, the season stats and the
 * milestones all follow from it. These are the shapes every side shares (competition stores the
 * log, the apps queue it offline, development and notifications read it after sync).
 *
 * Sport-agnostic: "goal" is the scoring event of any sport whose competition records a score;
 * the words shown come from `sport(key).terminology` / `competition.scorerLabel`.
 */

export const MATCH_LOG_KINDS = [
  "kickoff",
  "goal",
  "shot",
  "substitution",
  "card",
  "injury_flag",
  "period_end",
  "full_time",
  "note",
] as const;
export type MatchLogKind = (typeof MATCH_LOG_KINDS)[number];

export const isMatchLogKind = (k: unknown): k is MatchLogKind =>
  typeof k === "string" && (MATCH_LOG_KINDS as readonly string[]).includes(k);

export type MatchSide = "ours" | "theirs";
export type MatchCard = "yellow" | "red";

/** One entry of the log. Ids only: names are joined on read, for the roles allowed to see them. */
export interface MatchLogEvent {
  id: string;
  /** Made on the device that recorded it: the sync is idempotent on it (per fixture). */
  clientEventId: string;
  kind: MatchLogKind;
  /** Match minute (from the clock), 0 … 200. */
  minute: number;
  /** 1-based period (half, quarter …). */
  period: number;
  /** goal / shot / card: whose; ours only (the opponent's players are never recorded). */
  side: MatchSide | null;
  athleteId: string | null;
  assistAthleteId: string | null;
  inAthleteId: string | null;
  outAthleteId: string | null;
  card: MatchCard | null;
  /** kickoff of period 1: who starts on the pitch. */
  onPitch: readonly string[];
  /** note: the coach's own words (staff only, never shown to a family or a model). */
  noteText?: string | null;
  recordedAt: string;
  voidedAt: string | null;
}

/** Live events in log order: period, minute, then when they were recorded. Voided ones left out. */
export function liveMatchEvents<
  E extends Pick<MatchLogEvent, "period" | "minute" | "recordedAt" | "voidedAt">,
>(events: readonly E[]): E[] {
  return events
    .filter((e) => !e.voidedAt)
    .sort(
      (a, b) =>
        a.period - b.period ||
        a.minute - b.minute ||
        (a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : 0),
    );
}

/** What a recorded event must carry (the server checks it again with the squad). */
export function validateMatchLogEvent(
  e: Pick<
    MatchLogEvent,
    | "kind"
    | "minute"
    | "period"
    | "side"
    | "athleteId"
    | "assistAthleteId"
    | "inAthleteId"
    | "outAthleteId"
    | "card"
    | "noteText"
    | "onPitch"
  >,
): string | null {
  if (!isMatchLogKind(e.kind)) return "Unknown match event";
  if (!Number.isInteger(e.minute) || e.minute < 0 || e.minute > 200)
    return "The minute is 0 to 200";
  if (!Number.isInteger(e.period) || e.period < 1 || e.period > 10) return "The period is 1 to 10";
  if (e.kind === "goal" || e.kind === "shot") {
    if (e.side !== "ours" && e.side !== "theirs") return "Say whose it was";
    if (e.side === "theirs" && (e.athleteId || e.assistAthleteId))
      return "The other team's players are never named";
    if (e.assistAthleteId && e.assistAthleteId === e.athleteId) return "The assist is someone else";
  }
  if (e.kind === "substitution") {
    if (!e.inAthleteId || !e.outAthleteId) return "A substitution needs who came on and off";
    if (e.inAthleteId === e.outAthleteId) return "Choose two different players";
  }
  if (e.kind === "card") {
    if (e.card !== "yellow" && e.card !== "red") return "Choose the card";
    if (!e.athleteId) return "Choose the player";
  }
  if (e.kind === "injury_flag" && !e.athleteId) return "Choose the player";
  if (e.kind === "note" && !(e.noteText ?? "").trim()) return "Write or dictate the note";
  if ((e.noteText ?? "").length > 1000) return "Keep the note under 1000 characters";
  if (e.onPitch.length > 30) return "Too many players on the pitch";
  if (new Set(e.onPitch).size !== e.onPitch.length) return "A player is listed twice";
  return null;
}

/**
 * Which live channel an event (or its void) goes out on: the scoreboard (`family`: staff and
 * the team's families), `staff` only (substitutions, cards, shots, notes), or `medical` (an
 * injury flag: staff and medical staff, never a family broadcast). The live filter enforces it.
 */
export function matchAudience(kind: MatchLogKind): "family" | "staff" | "medical" {
  if (kind === "injury_flag") return "medical";
  if (kind === "kickoff" || kind === "goal" || kind === "period_end" || kind === "full_time")
    return "family";
  return "staff";
}
