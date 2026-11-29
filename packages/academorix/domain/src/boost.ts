import { currencyExponent } from "./billing";
import { isMarketingChannel, placeholdersIn, type MarketingChannel } from "./marketing";

/*
 * Boost (ACA-1521, ideas bank B5): one short guided flow, never an ads manager (DH-0126). The
 * academy picks its words, a link to its own page, an area around the venue, a daily budget and
 * dates. Boost then runs it in two places:
 *
 *   meta        a paid advert in the academy's OWN Meta ad account (the Meta ad-account connector,
 *               services/comms/marketing/meta-ads-*.ts). The academy pays Meta directly; Academorix
 *               never holds the money. Aimed at adults only (`META_AGE_MIN`), placed by area, no
 *               audience list, no interest and no member data ever leaves for Meta.
 *   own channels the academy's own marketing channels (email, push, in-app, SMS): a marketing
 *               campaign the boost makes when it is approved, so every consent rule of campaigns
 *               holds unchanged (guardians and adult athletes only, an opt-in in both layers,
 *               the allow-listed personalisation fields, never a child's name).
 *
 * Money is integer minor units of the ad account's currency (Meta takes budgets in the smallest
 * unit too). A boost is approved by a member other than the one who made or sent it (the
 * two-person rule of campaigns, 2.6), and the server enforces every rule here again.
 *
 * Pure: the console, the mobile app and the marketing service read the same rules.
 */

/** The life of a boost. Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type BoostState =
  | "draft"
  | "submitted"
  | "launching"
  | "active"
  | "paused"
  | "ended"
  | "failed"
  | "cancelled";

export const BOOST_STATES: readonly BoostState[] = [
  "draft",
  "submitted",
  "launching",
  "active",
  "paused",
  "ended",
  "failed",
  "cancelled",
];

export const isBoostState = (s: string): s is BoostState => BOOST_STATES.some((x) => x === s);

/** Why a boost is paused: a member pressed Pause, or the server stopped spending on its own. */
export type BoostPauseReason = "member" | "switched_off" | "add_on_ended" | "disconnected";

const NEXT: Readonly<Record<BoostState, readonly BoostState[]>> = {
  draft: ["submitted", "cancelled"],
  // Sent back to the author, cancelled, or approved (launching).
  submitted: ["draft", "launching", "cancelled"],
  launching: ["active", "failed"],
  active: ["paused", "ended"],
  paused: ["active", "ended"],
  ended: [],
  failed: [],
  cancelled: [],
};

/** Is `from` → `to` a step a boost may take? */
export const canTransitionBoost = (from: BoostState, to: BoostState): boolean =>
  NEXT[from].includes(to);

/** Only a draft is edited. */
export const boostEditable = (s: BoostState): boolean => s === "draft";

/** States in which Meta may be spending (the hourly check and a disconnect pause these). */
export const boostMaySpend = (s: BoostState): boolean => s === "active" || s === "launching";

/** Adverts are never aimed at minors (ideas bank B5, AGENTS.md marketing rules). */
export const META_AGE_MIN = 18;
export const META_AGE_MAX = 65;

export const BOOST_LIMITS = Object.freeze({
  nameMin: 2,
  nameMax: 120,
  headlineMax: 40,
  primaryTextMax: 500,
  linkMax: 2048,
  radiusKmMin: 1,
  radiusKmMax: 80,
  /** A boost runs at least one day and at most thirty. */
  minDays: 1,
  maxDays: 30,
  /** The daily budget, in whole units of the account's currency (1 to 10,000 a day). */
  dailyBudgetMinMajor: 1,
  dailyBudgetMaxMajor: 10_000,
  /** A start a few minutes in the past is accepted (the clock of the member's device). */
  startSlackMs: 5 * 60_000,
});

const DAY_MS = 86_400_000;

/** The area an advert is shown in: a circle around a point (the venue). */
export interface BoostArea {
  latitude: number;
  longitude: number;
  radiusKm: number;
}

/** The paid Meta part of a boost (absent = own channels only). */
export interface BoostMetaPart {
  /** The advert's headline (≤ 40). */
  headline: string;
  /** The advert's text (≤ 500). */
  primaryText: string;
  /** The academy's own page the advert opens (https). */
  link: string;
  area: BoostArea;
  /** Integer minor units of `currency` per day. */
  dailyBudgetMinor: number;
  /** The ad account's currency (ISO 4217), set by the server from the connected account. */
  currency: string;
}

/** What a member writes for a boost (the own-channel words are a MarketingContent, checked apart). */
export interface BoostDraft {
  name: string;
  /** ISO 8601. */
  startsAt: string;
  /** ISO 8601. */
  endsAt: string;
  meta: BoostMetaPart | null;
  /** The academy's own channels the boost also sends on (may be empty when `meta` is set). */
  ownChannels: MarketingChannel[];
}

/** The daily budget bounds in minor units of a currency. */
export function boostBudgetBounds(currency: string): { min: number; max: number } {
  const unit = 10 ** currencyExponent(currency);
  return {
    min: BOOST_LIMITS.dailyBudgetMinMajor * unit,
    max: BOOST_LIMITS.dailyBudgetMaxMajor * unit,
  };
}

/** Whole days the boost runs (a part day counts as a day). */
export function boostDays(startsAt: string, endsAt: string): number {
  const ms = Date.parse(endsAt) - Date.parse(startsAt);
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / DAY_MS) : 0;
}

/** The most a boost can spend: its daily budget for every day it runs (integer minor units). */
export function boostMaxSpendMinor(dailyBudgetMinor: number, startsAt: string, endsAt: string) {
  return dailyBudgetMinor * boostDays(startsAt, endsAt);
}

function httpsLinkProblem(link: string): string | null {
  if (!link || link.length > BOOST_LIMITS.linkMax) return "Add the page the advert opens";
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return "The advert's link is not a web address";
  }
  if (url.protocol !== "https:") return "The advert's link must start with https://";
  if (url.username || url.password) return "The advert's link can't carry a sign-in";
  if (!url.hostname.includes(".")) return "The advert's link must be a public web address";
  return null;
}

function areaProblem(a: BoostArea | null | undefined): string | null {
  if (!a) return "Pick the area the advert is shown in";
  const finite = [a.latitude, a.longitude, a.radiusKm].every((n) => Number.isFinite(n));
  if (!finite || a.latitude < -90 || a.latitude > 90 || a.longitude < -180 || a.longitude > 180)
    return "Pick the area the advert is shown in";
  if (a.radiusKm < BOOST_LIMITS.radiusKmMin || a.radiusKm > BOOST_LIMITS.radiusKmMax)
    return `The area is ${BOOST_LIMITS.radiusKmMin} to ${BOOST_LIMITS.radiusKmMax} km around the venue`;
  return null;
}

/** Problems with the paid Meta part (empty = valid). */
export function validateBoostMeta(m: BoostMetaPart): string[] {
  const problems: string[] = [];
  const headline = m.headline?.trim() ?? "";
  const text = m.primaryText?.trim() ?? "";
  if (!headline) problems.push("Write the advert's headline");
  else if (headline.length > BOOST_LIMITS.headlineMax)
    problems.push(`The headline is longer than ${BOOST_LIMITS.headlineMax} characters`);
  if (!text) problems.push("Write the advert's text");
  else if (text.length > BOOST_LIMITS.primaryTextMax)
    problems.push(`The advert's text is longer than ${BOOST_LIMITS.primaryTextMax} characters`);
  // An advert is public: nothing in it is filled per person, so no field can carry a name.
  if (placeholdersIn(headline).length || placeholdersIn(text).length)
    problems.push("An advert is the same for everyone: remove the {{…}} fields");
  const link = httpsLinkProblem(m.link);
  if (link) problems.push(link);
  const area = areaProblem(m.area);
  if (area) problems.push(area);
  if (!/^[A-Z]{3}$/.test(m.currency ?? "")) problems.push("Connect the ad account first");
  else {
    const { min, max } = boostBudgetBounds(m.currency);
    if (!Number.isSafeInteger(m.dailyBudgetMinor) || m.dailyBudgetMinor < min)
      problems.push(
        `The daily budget is at least ${BOOST_LIMITS.dailyBudgetMinMajor} ${m.currency}`,
      );
    else if (m.dailyBudgetMinor > max)
      problems.push(
        `The daily budget is at most ${BOOST_LIMITS.dailyBudgetMaxMajor.toLocaleString("en")} ${m.currency}`,
      );
  }
  return problems;
}

/** Problems with a boost (empty = valid). The own-channel words are checked by `validateContent`. */
export function validateBoostDraft(d: BoostDraft, now: Date): string[] {
  const problems: string[] = [];
  const name = d.name?.trim() ?? "";
  if (name.length < BOOST_LIMITS.nameMin || name.length > BOOST_LIMITS.nameMax)
    problems.push("Name the boost");
  const start = Date.parse(d.startsAt);
  const end = Date.parse(d.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) problems.push("Pick the dates");
  else {
    if (start < now.getTime() - BOOST_LIMITS.startSlackMs)
      problems.push("The boost can't start in the past");
    if (end <= start) problems.push("The boost ends after it starts");
    else {
      const days = boostDays(d.startsAt, d.endsAt);
      if (days > BOOST_LIMITS.maxDays)
        problems.push(`A boost runs at most ${BOOST_LIMITS.maxDays} days`);
      if (d.meta && end - start < BOOST_LIMITS.minDays * DAY_MS)
        problems.push("An advert runs at least one day");
    }
  }
  const channels = d.ownChannels ?? [];
  if (new Set(channels).size !== channels.length) problems.push("List each channel once");
  if (channels.some((c) => !isMarketingChannel(c)))
    problems.push("Channels are email, push, in-app or SMS");
  if (!d.meta && channels.length === 0) problems.push("Pick Meta, your own channels, or both");
  if (d.meta) problems.push(...validateBoostMeta(d.meta));
  return problems;
}

/**
 * Meta's targeting for a boost: the circle around the venue, adults only, no list, no interest.
 * The one place the targeting is built, so a test can prove an advert never reaches a minor.
 */
export function metaTargeting(area: BoostArea): {
  geo_locations: {
    custom_locations: {
      latitude: number;
      longitude: number;
      radius: number;
      distance_unit: "kilometer";
    }[];
  };
  age_min: number;
  age_max: number;
} {
  return {
    geo_locations: {
      custom_locations: [
        {
          latitude: area.latitude,
          longitude: area.longitude,
          radius: Math.round(area.radiusKm),
          distance_unit: "kilometer",
        },
      ],
    },
    age_min: META_AGE_MIN,
    age_max: META_AGE_MAX,
  };
}

/**
 * An amount Meta reports in major units as text ("12.34") → integer minor units of the currency.
 * Integer arithmetic only (no float ever holds money); extra decimals are dropped, not rounded up.
 * Anything that is not a plain non-negative decimal answers null.
 */
export function metaAmountToMinor(text: string, currency: string): number | null {
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(text.trim());
  if (!m) return null;
  const exp = currencyExponent(currency);
  const frac = (m[2] ?? "").slice(0, exp).padEnd(exp, "0");
  const minor = Number(m[1]) * 10 ** exp + (exp ? Number(frac) : 0);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** An ad account id as a member may see it: its last four digits only. */
export function maskAdAccountId(id: string): string {
  const digits = id.replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "••••";
}
