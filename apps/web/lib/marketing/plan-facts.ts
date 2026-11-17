/**
 * The landing's one door to plan, allowance and price-book knowledge (boundary crossings K1, K2 and
 * K9 of `docs/plans/landing-boundaries-2026-11-17.md`).
 *
 * The plans, their limits, the AI and video allowances, the trial, the founding offer and the price
 * book versions belong to the product (`@academorix/domain`, the same tables the public catalogue
 * endpoint serves). Sections, pages and the price table import them from here, never from the
 * package, so the day the product publishes them as a contract this file is the only one that
 * changes. Nothing here computes or formats: that stays in `./prices` and `money`.
 */
export {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  AI_TOKEN_CREDITS_PER_MONTH,
  AI_TRIAL_TOKEN_CREDITS,
  ANNUAL_MONTHS_CHARGED,
  FOUNDING_OFFERS,
  METERS,
  MOST_POPULAR_PLAN,
  PACKS,
  PLAN_CATALOGUE,
  SIDEKICK_PACKS,
  TRIAL_DAYS,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_MINUTES_PER_UNIT,
  VIDEO_PACKS,
  cappedMonth,
  isAcademyPlanId,
  offerPriceFor,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
  rateMonth,
} from "@academorix/domain";
export type { AcademyPlanId, AddOnId, CatalogueCurrency, MonthUsage } from "@academorix/domain";
