/**
 * The landing's one door to plan, allowance and price-book knowledge (boundary crossings K1, K2 and
 * K9 of `cbc6fc6270:docs/plans/landing-boundaries-2026-11-17.md`).
 *
 * The plans, their limits, the AI and video allowances, the trial, the founding offer and the price
 * book versions belong to the product (`@academorix/domain`, the same tables the public catalogue
 * endpoint serves). Sections, pages and the price table import them from here, never from the
 * package, so the day the product publishes them as a contract this file is the only one that
 * changes. Nothing here computes or formats: that stays in `../../constants/marketing/prices` and `money`.
 */
export {
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  AI_TOKEN_CREDITS_PER_MONTH,
  AI_TRIAL_TOKEN_CREDITS,
  ANNUAL_MONTHS_CHARGED,
  DEFAULT_PRICE_BOOK,
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_KEY,
  METERS,
  MOST_POPULAR_PLAN,
  PACKS,
  PLAN_CATALOGUE,
  PRICE_BOOK_VERSIONS,
  SELF_SERVE_PLANS,
  SIDEKICK_PACKS,
  SIDEKICK_PACK_IDS,
  TRIAL_DAYS,
  TRIAL_PLAN,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_MINUTES_PER_UNIT,
  VIDEO_PACKS,
  cappedMonth,
  isAcademyPlanId,
  isAddOnComing,
  offerPriceFor,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
  rateMonth,
} from "@academorix/domain";
export type {
  AcademyPlanId,
  AddOnId,
  AddOnOnPlan,
  CatalogueCurrency,
  MonthUsage,
  PriceQuote,
} from "@academorix/domain";
