import { underScoreAge } from "../site-results";
import type { MatchLogEvent } from "./events";
import { matchState, type MatchPhase } from "./score";

/*
 * L-C1 (ACA-1452): a live scoreboard link for one match. A coach makes a public, unguessable,
 * expiring and revocable link; whoever opens it sees the counts and the team names, and nothing
 * about a person. The rules live here so the privacy shape is tested without a database:
 *
 * 1. The view is built from the match log by construction: side, minute and period of each goal,
 *    the score, the phase. No athlete id, name, shirt number, card, substitution, injury flag or
 *    note can reach it (none is read).
 * 2. The other side's club name only when the coach chose to show it on this link.
 * 3. A team under 9 never shows a score in public (the website rule, `underScoreAge`): no link is
 *    made for one, and a link read after the team's age group changed shows no counts.
 * 4. A link lives from its making until a few hours after the match ends, at most two days.
 */

/** The raw token: 32 random bytes as base64url (43 characters). */
export const SCOREBOARD_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** A link outlives the match's planned end by this much (extra time, a late start). */
export const SCOREBOARD_AFTER_END_HOURS = 3;
/** The longest a link may live, whatever the coach asks. */
export const SCOREBOARD_MAX_HOURS = 48;
/** Live links per match at once (a coach shares one link; a few for a mistake or two). */
export const SCOREBOARD_MAX_LIVE_LINKS = 5;

const HOUR = 3_600_000;

export type ScoreboardExpiry =
  | { ok: true; expiresAt: Date }
  | { ok: false; reason: "ttl_invalid" | "match_over" };

/**
 * When a new link stops working. `ttlHours` (1 to 48, whole hours) when the coach asks for one;
 * otherwise until three hours after the match's planned end, but at least one hour from now and
 * never more than 48 hours. A match that ended more than three hours ago gets no link.
 */
export function scoreboardLinkExpiry(
  now: Date,
  match: { endsAt: Date },
  ttlHours?: number | null,
): ScoreboardExpiry {
  const ceiling = now.getTime() + SCOREBOARD_MAX_HOURS * HOUR;
  const afterEnd = match.endsAt.getTime() + SCOREBOARD_AFTER_END_HOURS * HOUR;
  if (afterEnd <= now.getTime()) return { ok: false, reason: "match_over" };
  if (ttlHours !== undefined && ttlHours !== null) {
    if (!Number.isInteger(ttlHours) || ttlHours < 1 || ttlHours > SCOREBOARD_MAX_HOURS)
      return { ok: false, reason: "ttl_invalid" };
    return { ok: true, expiresAt: new Date(now.getTime() + ttlHours * HOUR) };
  }
  const at = Math.min(ceiling, Math.max(afterEnd, now.getTime() + HOUR));
  return { ok: true, expiresAt: new Date(at) };
}

/** Whether a team's age group may ever show a score in public (never under 9). */
export const scoreboardAllowed = (ageGroup: string | null | undefined): boolean =>
  !underScoreAge(ageGroup);

export interface PublicScoreboardGoal {
  side: "ours" | "theirs";
  minute: number;
  period: number;
}

/** What the public link shows: counts and team names only. */
export interface PublicScoreboard {
  /** Our team's name as the academy calls it ("U12 Girls"). */
  teamName: string;
  /** The other side's club name, only when the coach chose to show it. */
  opponent: string | null;
  sportKey: string;
  startsAt: string;
  /** Null when the team's age group hides scores in public. */
  ours: number | null;
  theirs: number | null;
  phase: MatchPhase;
  period: number;
  minute: number;
  /** Goals by side and time, voids left out; empty when scores are hidden. */
  goals: PublicScoreboardGoal[];
  scoresHidden: boolean;
}

export interface PublicScoreboardInput {
  teamName: string;
  opponentName: string | null;
  showOpponent: boolean;
  sportKey: string;
  ageGroup: string | null;
  startsAt: Date;
  events: readonly Pick<
    MatchLogEvent,
    "kind" | "side" | "minute" | "period" | "recordedAt" | "voidedAt"
  >[];
}

/** The public view of one match. Reads only the fields that carry no person. */
export function publicScoreboard(i: PublicScoreboardInput): PublicScoreboard {
  const live = i.events.filter((e) => !e.voidedAt);
  const s = matchState(live);
  const hidden = !scoreboardAllowed(i.ageGroup);
  const goals: PublicScoreboardGoal[] = [];
  if (!hidden)
    for (const e of live)
      if (e.kind === "goal" && (e.side === "ours" || e.side === "theirs"))
        goals.push({ side: e.side, minute: e.minute, period: e.period });
  goals.sort((a, b) => a.period - b.period || a.minute - b.minute);
  return {
    teamName: i.teamName,
    opponent: i.showOpponent ? i.opponentName : null,
    sportKey: i.sportKey,
    startsAt: i.startsAt.toISOString(),
    ours: hidden ? null : s.ours,
    theirs: hidden ? null : s.theirs,
    phase: s.phase,
    period: s.period,
    minute: s.minute,
    goals,
    scoresHidden: hidden,
  };
}

/** Whether a link may still be read: not revoked and not expired. */
export const scoreboardLinkLive = (
  link: { expiresAt: Date; revokedAt?: Date | null },
  now: Date,
): boolean => !link.revokedAt && link.expiresAt.getTime() > now.getTime();

export type ScoreboardLocale = "en" | "ar" | "ru";

/** The public page of a link on the landing (`/live/<token>`, `/ar/live/<token>`, `/ru/…`). */
export function scoreboardUrl(origin: string, token: string, locale: ScoreboardLocale): string {
  const base = origin.replace(/\/+$/, "");
  const prefix = locale === "ar" ? "/ar" : locale === "ru" ? "/ru" : "";
  return `${base}${prefix}/live/${encodeURIComponent(token)}`;
}
