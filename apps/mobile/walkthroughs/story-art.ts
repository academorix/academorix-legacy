import type { BrandIllustrationName } from "@academorix/brand/illustrations";

/*
 * Story illustrations (spec 053, decision O7): a picture per slide, resolved from the story's
 * Illustration Ref (`<story id>.<slide n>`) only when the story opens. Never a URL or a stock
 * photo. A slide shows the brand's bold illustration set (`@academorix/brand/illustrations`);
 * the five subjects the set has no drawing for yet (venue, goal, signed document, access log,
 * news feed) keep a plain icon until the brand adds them (component map §4).
 */
/** The subjects drawn as an icon until the set has them. */
export type StandInIcon = "venue" | "goal" | "signed-document" | "access-log" | "news-feed";

export type StoryArt =
  | { kind: "art"; name: BrandIllustrationName }
  | { kind: "icon"; icon: StandInIcon };

const art = (name: BrandIllustrationName): StoryArt => ({ kind: "art", name });
const icon = (i: StandInIcon): StoryArt => ({ kind: "icon", icon: i });

const BY_STORY: Record<string, readonly StoryArt[]> = {
  "mobile.coach.today": [
    art("empty-week"),
    icon("venue"),
    art("welcome-safety"),
    art("attendance"),
  ],
  "mobile.coach.roster": [art("team-pennant"), art("primer-profile"), art("team-pennant")],
  "mobile.coach.plans": [art("structure"), art("primer-calendar"), art("structure")],
  "mobile.coach.me": [art("primer-profile"), art("notifications"), art("preferences")],
  "mobile.family.home": [
    art("welcome-family"),
    art("fees"),
    art("welcome-safety"),
    art("primer-profile"),
  ],
  "mobile.family.schedule": [art("empty-week"), art("pennant-win"), art("primer-calendar")],
  "mobile.family.progress": [art("welcome-progress"), art("pennant-win"), icon("goal")],
  "mobile.family.payments": [art("fees"), art("payment"), art("fees")],
  "mobile.family.family": [art("team-pennant"), icon("signed-document"), icon("access-log")],
  "mobile.athlete.home": [art("empty-week"), icon("news-feed"), art("primer-calendar")],
  "mobile.athlete.schedule": [art("empty-week"), art("notifications"), art("primer-calendar")],
  "mobile.athlete.progress": [art("primer-profile"), art("welcome-progress"), art("pennant-win")],
  "mobile.athlete.goals": [icon("goal"), art("preferences"), art("pennant-win")],
  "mobile.athlete.me": [art("primer-profile"), art("notifications"), art("preferences")],
};

/** Every story id with a picture list (for tests). */
export const STORY_ART_IDS = Object.keys(BY_STORY);

export function illustrationFor(ref: string): StoryArt {
  const dot = ref.lastIndexOf(".");
  const list = BY_STORY[ref.slice(0, dot)];
  return list?.[Number(ref.slice(dot + 1)) - 1] ?? art("welcome-family");
}
