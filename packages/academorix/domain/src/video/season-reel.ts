import { highlightDeliverable } from "./highlights";

/*
 * L-C1 (ACA-1452): the season in review reel for a family (board mobile-canvas
 * `MobileFamilySeasonReel`). A short reel of one child's season made from the academy's own
 * records: sessions attended, awards given, best moments from matches, and the child's approved
 * highlight reels. The rules live here so they are tested without a database:
 *
 * 1. Made only after a guardian agrees for this child (an adult athlete for themself). A child
 *    never agrees for themself. The agreement is recorded with who, when and the words' version;
 *    withdrawing it deletes the reel.
 * 2. Video comes only from highlight reels a coach approved, and only while the child and everyone
 *    left visible in each reel still have their video consents (`highlightDeliverable`, re-checked
 *    on every read, never only when the reel was made).
 * 3. No model writes or picks anything: the moments are chosen by fixed rules below, so no child's
 *    data is sent to Academorix AI (the AI consent is honoured by never asking for it).
 * 4. The reel uses the child's drawn character, never a photo. A shared picture carries numbers
 *    only: no name, no team, no place.
 * 5. A reel needs at least 12 attended sessions in the season.
 */

/** Sessions a child needs to have attended this season before a reel can be made. */
export const SEASON_REEL_MIN_SESSIONS = 12;

/**
 * The version of the agreement's words (`mobile.seasonReel.consent.agree` in every language).
 * Every agreement records it. Bump it whenever the words change.
 */
export const SEASON_REEL_CONSENT_TEXT_VERSION = "2026-11-29.1";

/** Best moments shown in a reel. */
export const SEASON_REEL_MAX_MOMENTS = 3;
/** Awards listed by name in a reel (the rest are counted). */
export const SEASON_REEL_MAX_AWARDS = 3;
/** Highlight reels a season reel links to at most. */
export const SEASON_REEL_MAX_HIGHLIGHTS = 6;

export interface SeasonReelProgram {
  /** The team or programme's name ("U10 Boys"), never a person. */
  label: string;
  count: number;
}

export interface SeasonReelSessions {
  attended: number;
  /** Sessions with a confirmed register the child was expected at. */
  total: number;
  byProgram: SeasonReelProgram[];
}

export type SeasonReelAwardKind = "medal" | "badge";

export interface SeasonReelAward {
  awardId: string;
  name: string;
  level: string | null;
  issuedAt: string;
  kind: SeasonReelAwardKind;
}

/** One of the child's matches this season, as the result says. */
export interface SeasonReelMatch {
  fixtureId: string;
  startsAt: string;
  /** The other club's name (the reel is the family's own; a shared picture never carries it). */
  opponent: string | null;
  ours: number;
  theirs: number;
  /** The child's own goals in the match (from the result's scorers). */
  goals: number;
}

/** An approved highlight reel of the child, with who else is left visible in it. */
export interface SeasonReelHighlightSource {
  reelId: string;
  fixtureId: string;
  startsAt: string;
  durationMs: number;
  clipCount: number;
  featuredAthleteId: string;
  visibleAthleteIds: readonly string[];
}

export type SeasonReelMoment =
  | {
      kind: "goals";
      fixtureId: string;
      on: string;
      goals: number;
      ours: number;
      theirs: number;
      opponent: string | null;
    }
  | {
      kind: "win";
      fixtureId: string;
      on: string;
      ours: number;
      theirs: number;
      opponent: string | null;
    }
  | { kind: "award"; awardId: string; on: string; name: string; level: string | null };

/** An automatic grant (a milestone, a streak) is a badge; one a person gave is a medal. */
export function seasonAwardKind(templateKind: string, automatic: boolean): SeasonReelAwardKind {
  return automatic || templateKind === "milestone" ? "badge" : "medal";
}

/** Whether a reel can be made yet, and how many sessions are still needed. */
export function seasonReelEligibility(attended: number): { eligible: boolean; needed: number } {
  const a = Math.max(0, Math.floor(attended));
  return {
    eligible: a >= SEASON_REEL_MIN_SESSIONS,
    needed: Math.max(0, SEASON_REEL_MIN_SESSIONS - a),
  };
}

const byDateDesc = (a: { on: string }, b: { on: string }) => b.on.localeCompare(a.on);

/**
 * The best moments, by fixed rules (no model): first the matches where the child scored, most
 * goals first, a win before a draw or loss, the later match first; then wins without a goal,
 * the biggest margin first; then a medal (the latest). At most three, each match once.
 */
export function seasonReelMoments(
  matches: readonly SeasonReelMatch[],
  awards: readonly SeasonReelAward[],
  max = SEASON_REEL_MAX_MOMENTS,
): SeasonReelMoment[] {
  const out: SeasonReelMoment[] = [];
  const used = new Set<string>();
  const scored = matches
    .filter((m) => m.goals > 0)
    .slice()
    .sort(
      (a, b) =>
        b.goals - a.goals ||
        Number(b.ours > b.theirs) - Number(a.ours > a.theirs) ||
        b.startsAt.localeCompare(a.startsAt),
    );
  for (const m of scored) {
    if (out.length >= max) break;
    used.add(m.fixtureId);
    out.push({
      kind: "goals",
      fixtureId: m.fixtureId,
      on: m.startsAt,
      goals: m.goals,
      ours: m.ours,
      theirs: m.theirs,
      opponent: m.opponent,
    });
  }
  const wins = matches
    .filter((m) => m.ours > m.theirs && !used.has(m.fixtureId))
    .slice()
    .sort(
      (a, b) => b.ours - b.theirs - (a.ours - a.theirs) || b.startsAt.localeCompare(a.startsAt),
    );
  for (const m of wins) {
    if (out.length >= max) break;
    used.add(m.fixtureId);
    out.push({
      kind: "win",
      fixtureId: m.fixtureId,
      on: m.startsAt,
      ours: m.ours,
      theirs: m.theirs,
      opponent: m.opponent,
    });
  }
  const medal = awards
    .filter((x) => x.kind === "medal")
    .map((x) => ({ ...x, on: x.issuedAt }))
    .sort(byDateDesc)[0];
  if (medal && out.length < max)
    out.push({
      kind: "award",
      awardId: medal.awardId,
      on: medal.issuedAt,
      name: medal.name,
      level: medal.level,
    });
  return out;
}

export interface SeasonReelAwards {
  medals: number;
  badges: number;
  /** The latest awards by name, at most three. */
  top: SeasonReelAward[];
}

export function seasonReelAwards(awards: readonly SeasonReelAward[]): SeasonReelAwards {
  return {
    medals: awards.filter((x) => x.kind === "medal").length,
    badges: awards.filter((x) => x.kind === "badge").length,
    top: awards
      .slice()
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
      .slice(0, SEASON_REEL_MAX_AWARDS),
  };
}

/**
 * The highlight reels a season reel may show now: approved reels of this child where the child
 * and everyone left visible still consent. `consented` is the current answer of
 * `safety.videoConsents`, read for this request. Newest first, at most six.
 */
export function seasonReelHighlights(
  sources: readonly SeasonReelHighlightSource[],
  athleteId: string,
  consented: ReadonlySet<string>,
): SeasonReelHighlightSource[] {
  return sources
    .filter((s) => s.featuredAthleteId === athleteId)
    .filter((s) =>
      highlightDeliverable(
        s.visibleAthleteIds.map((id) => ({ athleteId: id })),
        s.featuredAthleteId,
        consented,
      ),
    )
    .slice()
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .slice(0, SEASON_REEL_MAX_HIGHLIGHTS);
}

/** Who may agree to (and withdraw) a child's reel. */
export type SeasonReelDecider = "guardian" | "adult_self" | "minor_self" | "none";

export function seasonReelDecider(x: {
  isGuardian: boolean;
  isSelf: boolean;
  age: number;
}): SeasonReelDecider {
  if (x.isGuardian) return "guardian";
  if (x.isSelf) return x.age >= 18 ? "adult_self" : "minor_self";
  return "none";
}

/** Only a guardian (or an adult athlete for themself) may agree, withdraw or share. */
export const seasonReelMayDecide = (d: SeasonReelDecider): boolean =>
  d === "guardian" || d === "adult_self";

/** The shared picture: numbers only, never a name, a team, a place or a date of birth. */
export interface SeasonReelPicture {
  academyName: string;
  seasonName: string;
  sessions: number;
  medals: number;
}

export function seasonReelPicture(x: {
  academyName: string;
  seasonName: string;
  sessions: SeasonReelSessions;
  awards: SeasonReelAwards;
}): SeasonReelPicture {
  return {
    academyName: x.academyName,
    seasonName: x.seasonName,
    sessions: x.sessions.attended,
    medals: x.awards.medals,
  };
}

/** A reel is kept until 60 days after its season ends (then deleted with its record). */
export const SEASON_REEL_KEEP_DAYS = 60;

export function seasonReelRetentionUntil(seasonEndsOn: string): Date {
  const end = new Date(`${seasonEndsOn}T23:59:59Z`);
  return new Date(end.getTime() + SEASON_REEL_KEEP_DAYS * 86_400_000);
}
