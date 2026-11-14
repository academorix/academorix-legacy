/*
 * Auto stories (plan ai-full-scope §17): which moments become a story draft, and what kind of draft.
 * Pure. The assistant's subscribers map competition's match log and development's milestone awards
 * here; the other triggers (player of the match, other sports' results, a training highlight from the
 * coach's own media, the Studio drill of the week) are started by a coach.
 *
 *   lineup_confirmed   the kickoff entry (its starting players)            lineup card
 *   goal               our goal (never the other team's)                   moment card
 *   half_time          the end of the first period                         score card
 *   full_time          the confirmed full time, Victory frame on a win     score card
 *   player_of_match    the coach's pick                                    spotlight
 *   milestone          first goal, 10 appearances, hat-trick (awards)      milestone
 *   swimming_pb … gymnastics_medal   one athlete's result                  result card
 *   tournament_win     the team won a tournament                           trophy score card
 *   training_highlight the coach's own photo or clip                       highlight
 *   drill_of_week      a Studio drill (no child)                           drill card
 */

export const STORY_TRIGGERS = [
  "lineup_confirmed",
  "goal",
  "half_time",
  "full_time",
  "player_of_match",
  "milestone",
  "swimming_pb",
  "athletics_time",
  "belt_grading",
  "gymnastics_medal",
  "tournament_win",
  "training_highlight",
  "drill_of_week",
] as const;
export type StoryTrigger = (typeof STORY_TRIGGERS)[number];

export const isStoryTrigger = (v: string): v is StoryTrigger =>
  (STORY_TRIGGERS as readonly string[]).includes(v);

export const STORY_KINDS = [
  "lineup",
  "moment",
  "score_card",
  "spotlight",
  "milestone",
  "result",
  "highlight",
  "drill",
] as const;
export type StoryKind = (typeof STORY_KINDS)[number];

export const STORY_KIND: Record<StoryTrigger, StoryKind> = {
  lineup_confirmed: "lineup",
  goal: "moment",
  half_time: "score_card",
  full_time: "score_card",
  player_of_match: "spotlight",
  milestone: "milestone",
  swimming_pb: "result",
  athletics_time: "result",
  belt_grading: "result",
  gymnastics_medal: "result",
  tournament_win: "score_card",
  training_highlight: "highlight",
  drill_of_week: "drill",
};

/** Triggers a coach starts by hand (the rest come from the match log and awards). */
export const COACH_STARTED_TRIGGERS: readonly StoryTrigger[] = [
  "player_of_match",
  "swimming_pb",
  "athletics_time",
  "belt_grading",
  "gymnastics_medal",
  "tournament_win",
  "training_highlight",
  "drill_of_week",
];

/** Triggers about one athlete: the coach names who (tagged), consent decides what is shown. */
export const ATHLETE_TRIGGERS: readonly StoryTrigger[] = [
  "player_of_match",
  "milestone",
  "swimming_pb",
  "athletics_time",
  "belt_grading",
  "gymnastics_medal",
];

/** Triggers that carry the team's score (match facts). */
export const MATCH_TRIGGERS: readonly StoryTrigger[] = [
  "lineup_confirmed",
  "goal",
  "half_time",
  "full_time",
];

export type StoryFrame =
  | "match"
  | "victory"
  | "half_time"
  | "lineup"
  | "milestone"
  | "spotlight"
  | "result"
  | "trophy"
  | "highlight"
  | "drill";

/** The frame on the card. Victory only on a confirmed full time we won. */
export function storyFrame(
  trigger: StoryTrigger,
  score?: { ours: number; theirs: number } | null,
): StoryFrame {
  switch (trigger) {
    case "full_time":
      return score && score.ours > score.theirs ? "victory" : "match";
    case "half_time":
      return "half_time";
    case "goal":
      return "match";
    case "lineup_confirmed":
      return "lineup";
    case "milestone":
      return "milestone";
    case "player_of_match":
      return "spotlight";
    case "tournament_win":
      return "trophy";
    case "training_highlight":
      return "highlight";
    case "drill_of_week":
      return "drill";
    default:
      return "result";
  }
}

/** One message of competition's `match-events` topic, plus the entry's period (from the facts). */
export interface MatchEventMoment {
  kind: string;
  side: string | null;
  /** The log entry's period (period_end), when known. */
  period?: number | null;
}

/** The story trigger a match log entry starts, or null (most entries start none). */
export function triggerOfMatchEvent(e: MatchEventMoment): StoryTrigger | null {
  switch (e.kind) {
    case "kickoff":
      return "lineup_confirmed";
    case "goal":
      return e.side === "ours" ? "goal" : null;
    case "period_end":
      return e.period === 1 ? "half_time" : null;
    case "full_time_confirmed":
      return "full_time";
    default:
      return null;
  }
}

/** development's `award-issued`: only a celebrated milestone starts a story by itself. */
export function triggerOfAward(a: { kind: string; celebration?: boolean }): StoryTrigger | null {
  return a.kind === "issued" && a.celebration === true ? "milestone" : null;
}

/** The redelivery-safe key of a draft: one per source moment (a second message changes nothing). */
export function storyDedupeKey(
  trigger: StoryTrigger,
  source: { fixtureId?: string | null; eventId?: string | null; awardId?: string | null },
): string | null {
  if (trigger === "full_time" || trigger === "half_time")
    return source.fixtureId ? `${trigger}:${source.fixtureId}` : null;
  if (trigger === "milestone") return source.awardId ? `milestone:${source.awardId}` : null;
  if (MATCH_TRIGGERS.includes(trigger))
    return source.eventId ? `${trigger}:${source.eventId}` : null;
  return null;
}
