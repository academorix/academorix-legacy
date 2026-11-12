import { STORY_KIND, type StoryTrigger } from "./triggers";

/*
 * Auto stories (plan ai-full-scope §17): the rules every draft goes through, pure.
 *
 *   consent check   every child tagged in the story or shown in its media needs a current photo
 *                   consent (spec 055 "Media Consent"). A tagged child without it is left out (not
 *                   tagged, not named); a photo or clip showing such a child is dropped.
 *   naming          a child is named only with that consent; a caption naming a left-out child
 *                   is refused.
 *   opponents       never named: a caption that names the other team is refused.
 *   auto-publish    only a score card with no child (no tag, no media, no name) and only when the
 *                   academy turned `stories.autoPublishScoreCards` on. Everything else waits for
 *                   the team's coach or a media admin.
 *   approval        the coach of the team (a coach / head coach grant on its node) or a media admin
 *                   (holds `announcements.send` over the team): decided by the server.
 */

export const STORY_STATUSES = [
  "draft",
  "needs_approval",
  "approved",
  "auto_posted",
  "discarded",
] as const;
export type StoryStatus = (typeof STORY_STATUSES)[number];

export const STORY_AUDIENCES = ["team", "academy"] as const;
export type StoryAudience = (typeof STORY_AUDIENCES)[number];

/** Community stories last 24 hours (spec 055); "save to highlights" keeps them in the season. */
export const STORY_EXPIRY_HOURS = 24;
/** Story drafts are deleted 90 days after they were made (decided or not). */
export const STORY_RETENTION_DAYS = 90;
export const STORY_CAPTION_MAX = 500;

/** A photo or clip in a story: its file slot and who the coach said is in it (no face recognition). */
export interface StoryMediaRef {
  fileId: string;
  athleteIds: readonly string[];
}

export interface StoryConsentCheck {
  /** Children kept in the story (tagged, may be named). */
  tagged: string[];
  /** Children left out for want of photo consent (never named, never shown). */
  leftOut: string[];
  /** Media kept (everyone in it has consent). */
  media: StoryMediaRef[];
  /** How many photos / clips were dropped. */
  droppedMedia: number;
  checkedAt: string;
}

export function storyConsentCheck(i: {
  tagged: readonly string[];
  media: readonly StoryMediaRef[];
  photoConsented: ReadonlySet<string>;
  at: string;
}): StoryConsentCheck {
  const ok = (id: string) => i.photoConsented.has(id);
  const media = i.media.filter((m) => m.athleteIds.every(ok));
  const everyone = new Set([...i.tagged, ...i.media.flatMap((m) => m.athleteIds)]);
  const tagged = [...everyone].filter(ok);
  const leftOut = [...everyone].filter((id) => !ok(id));
  return {
    tagged,
    leftOut,
    media: media.map((m) => ({ fileId: m.fileId, athleteIds: [...m.athleteIds] })),
    droppedMedia: i.media.length - media.length,
    checkedAt: i.at,
  };
}

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Words in a club name that say nothing about which club it is. */
const GENERIC = new Set([
  "academy",
  "club",
  "juniors",
  "junior",
  "united",
  "city",
  "team",
  "youth",
  "school",
  "sports",
  "football",
  "the",
]);

/** Whether `text` names one of `opponents` (the whole name, or a distinctive word of it). */
export function mentionsOpponent(text: string, opponents: readonly (string | null | undefined)[]) {
  const t = ` ${fold(text)} `;
  for (const o of opponents) {
    if (!o) continue;
    const name = fold(o);
    if (name.length >= 3 && t.includes(` ${name} `)) return true;
    for (const w of name.split(" "))
      if (w.length >= 4 && !GENERIC.has(w) && t.includes(` ${w} `)) return true;
  }
  return false;
}

/** Whether `text` names one of these first names (a left-out child). */
export function mentionsName(text: string, names: readonly (string | null | undefined)[]) {
  const t = ` ${fold(text)} `;
  return names.some((n) => !!n && fold(n).length >= 2 && t.includes(` ${fold(n)} `));
}

/** Why a caption may not go out, or null: the opponent named, or a child without consent named. */
export function captionProblem(
  text: string,
  i: { opponents: readonly (string | null)[]; leftOutNames: readonly string[] },
): "opponent_named" | "child_without_consent_named" | null {
  if (mentionsOpponent(text, i.opponents)) return "opponent_named";
  if (mentionsName(text, i.leftOutNames)) return "child_without_consent_named";
  return null;
}

/** A team-level score card (half time, full time, tournament win). */
export const isScoreCard = (trigger: StoryTrigger) => STORY_KIND[trigger] === "score_card";

/**
 * Auto-publish only a score card with no child in it (no tag, no media, no name in any caption) and
 * only when the academy's setting is on. Everything else needs a coach or media admin.
 */
export function canAutoPublish(i: {
  trigger: StoryTrigger;
  tagged: readonly string[];
  media: readonly StoryMediaRef[];
  namesChild: boolean;
  academyAllows: boolean;
}): boolean {
  return (
    i.academyAllows &&
    isScoreCard(i.trigger) &&
    i.tagged.length === 0 &&
    i.media.length === 0 &&
    !i.namesChild
  );
}

export const storyStatusAfterCheck = (autoPublish: boolean): StoryStatus =>
  autoPublish ? "auto_posted" : "needs_approval";

/** Only the team's coach or a media admin approves, edits or discards (the server decides both). */
export const canApproveStory = (i: { coachOfTeam: boolean; mediaAdmin: boolean }) =>
  i.coachOfTeam || i.mediaAdmin;

/** Still open for a decision (captions and audience can change). */
export const isOpenStory = (status: string) => status === "draft" || status === "needs_approval";
