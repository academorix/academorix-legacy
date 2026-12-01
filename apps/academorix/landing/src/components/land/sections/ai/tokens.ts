/**
 * Numbers on the AI page come from the price book, never from the words: `{credits.pro}`,
 * `{video.business}` … are filled here from `@academorix/domain`, in the page's language with Latin
 * digits (apps/academorix/docs/src/internal/standards/ui.md, "Type").
 */
import {
  AI_TOKEN_CREDITS_PER_MONTH,
  AI_TRIAL_TOKEN_CREDITS,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_MINUTES_PER_UNIT,
  type AcademyPlanId,
} from "@/src/functions/marketing/plan-facts.function";

import { intlTag, type Locale } from "@/src/functions/i18n/locale.function";

const PLANS: readonly AcademyPlanId[] = ["starter", "pro", "business", "enterprise"];

/** The footage hours one video of the Video Analytics allowance covers (price book D5). */
const HOURS_PER_VIDEO = VIDEO_MINUTES_PER_UNIT / 60;

export interface AiFigures {
  /** Sidekick credits a month, Starter → Enterprise. */
  credits: number[];
  /** Video Analytics footage hours a month, Starter → Enterprise. */
  videoHours: number[];
  trialCredits: number;
}

export function aiFigures(): AiFigures {
  return {
    credits: PLANS.map((p) => AI_TOKEN_CREDITS_PER_MONTH[p] ?? 0),
    videoHours: PLANS.map((p) => VIDEO_ANALYSES_PER_MONTH[p] * HOURS_PER_VIDEO),
    trialCredits: AI_TRIAL_TOKEN_CREDITS,
  };
}

function format(n: number, locale: Locale): string {
  const tag = locale === "ru" ? "ru-RU" : locale === "en" ? "en-US" : intlTag(locale);
  return new Intl.NumberFormat(tag).format(n);
}

/** Replaces every `{credits.<plan>}`, `{credits.trial}` and `{video.<plan>}` in `text`. */
export function fillAi(text: string, figures: AiFigures, locale: Locale): string {
  return text.replace(/\{(credits|video)\.([a-z]+)\}/g, (whole, kind: string, key: string) => {
    if (kind === "credits" && key === "trial") return format(figures.trialCredits, locale);
    const i = PLANS.indexOf(key as AcademyPlanId);
    if (i < 0) return whole;
    return format(kind === "credits" ? figures.credits[i]! : figures.videoHours[i]!, locale);
  });
}
