import type { BrandIllustrationName } from "@academorix/brand/illustrations";

/*
 * Story illustrations (spec 053, decision O7): a picture per slide, resolved from the story's
 * Illustration Ref (`<story id>.<slide n>`) only when the story opens. Never a URL, a stock
 * photo or an icon: every slide shows a drawing of the brand's bold illustration set
 * (`@academorix/brand/illustrations`); a subject the set lacks is added there first.
 */

const BY_STORY: Record<string, readonly BrandIllustrationName[]> = {
  "mobile.coach.today": ["empty-week", "venue", "welcome-safety", "attendance"],
  "mobile.coach.roster": ["team-pennant", "primer-profile", "team-pennant"],
  "mobile.coach.plans": ["structure", "primer-calendar", "structure"],
  "mobile.coach.me": ["primer-profile", "notifications", "preferences"],
  "mobile.family.home": ["welcome-family", "fees", "welcome-safety", "primer-profile"],
  "mobile.family.schedule": ["empty-week", "pennant-win", "primer-calendar"],
  "mobile.family.progress": ["welcome-progress", "pennant-win", "goal"],
  "mobile.family.payments": ["fees", "payment", "fees"],
  "mobile.family.family": ["team-pennant", "signed-document", "access-log"],
  "mobile.athlete.home": ["empty-week", "news-feed", "primer-calendar"],
  "mobile.athlete.schedule": ["empty-week", "notifications", "primer-calendar"],
  "mobile.athlete.progress": ["primer-profile", "welcome-progress", "pennant-win"],
  "mobile.athlete.goals": ["goal", "preferences", "pennant-win"],
  "mobile.athlete.me": ["primer-profile", "notifications", "preferences"],
};

/** Every story id with a picture list (for tests). */
export const STORY_ART_IDS = Object.keys(BY_STORY);

export function illustrationFor(ref: string): BrandIllustrationName {
  const dot = ref.lastIndexOf(".");
  const list = BY_STORY[ref.slice(0, dot)];
  return list?.[Number(ref.slice(dot + 1)) - 1] ?? "welcome-family";
}
