import { currencyExponent } from "../billing/billing";
import { isMarketingChannel, placeholdersIn, type MarketingChannel } from "../comms/marketing";
import { isSiteImageKey, siteImageVisible, type SiteImagePeople } from "./site-image";

/*
 * Boost (ACA-1521, ideas bank B5): one short guided flow, never an ads manager (DH-0126). The
 * academy picks its words, a link to its own page, an area around the venue, a daily budget and
 * dates. Boost then runs it in two places:
 *
 *   meta        a paid advert in the academy's OWN Meta ad account (the Meta ad-account connector,
 *               services/academorix/marketing/src/modules/site/actions/meta-ads-*.ts). The academy pays Meta directly; Academorix
 *               never holds the money. Aimed at one of two audiences of Meta's own targeting
 *               inside the area (`BoostAudience`: parents nearby or adults nearby), never below
 *               `META_AGE_MIN`; no audience list, no interest and no member data ever leaves for Meta.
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

/**
 * Why a boost is paused: a member pressed Pause, or the server stopped spending on its own (a switch
 * or the add-on ended, a disconnect, or a family took back the consent its picture needs).
 */
export type BoostPauseReason =
  | "member"
  | "switched_off"
  | "add_on_ended"
  | "disconnected"
  | "consent_withdrawn";

/** What a boost promotes (the flow's first step): the list's label and the words' starting point. */
export type BoostPromote = "trial" | "event" | "open_day" | "post";

export const BOOST_PROMOTES: readonly BoostPromote[] = ["trial", "event", "open_day", "post"];

export const isBoostPromote = (v: unknown): v is BoostPromote =>
  typeof v === "string" && BOOST_PROMOTES.some((x) => x === v);

/** Meta's review of the advert, from the ad's `effective_status` (null: Meta has not said). */
export type BoostMetaReview = "in_review" | "approved" | "not_approved";

const IN_REVIEW = new Set(["PENDING_REVIEW", "IN_PROCESS"]);
const NOT_APPROVED = new Set(["DISAPPROVED", "WITH_ISSUES"]);
const APPROVED = new Set([
  "ACTIVE",
  "PAUSED",
  "CAMPAIGN_PAUSED",
  "ADSET_PAUSED",
  "ARCHIVED",
  "PREAPPROVED",
  "PENDING_BILLING_INFO",
]);

/** Meta's word for an ad's state → its review, or null for a word that says nothing about it. */
export function metaReviewOf(effectiveStatus: string): BoostMetaReview | null {
  if (IN_REVIEW.has(effectiveStatus)) return "in_review";
  if (NOT_APPROVED.has(effectiveStatus)) return "not_approved";
  if (APPROVED.has(effectiveStatus)) return "approved";
  return null;
}

/**
 * How a boost is shown in the console: one word with an icon (board BoostFlowP2), from its state
 * and, for an advert, what Meta said in its review. Never colour alone; the console maps each to
 * its icon and words.
 */
export type BoostShownStatus =
  | "draft"
  | "waiting_approval"
  | "sending"
  | "in_review"
  | "running"
  | "paused"
  | "finished"
  | "not_approved"
  | "stopped"
  | "cancelled";

export function boostShownStatus(
  state: BoostState,
  onMeta: boolean,
  review: BoostMetaReview | null,
): BoostShownStatus {
  switch (state) {
    case "draft":
      return "draft";
    case "submitted":
      return "waiting_approval";
    case "launching":
      return "sending";
    case "active":
      if (onMeta && review === "not_approved") return "not_approved";
      if (onMeta && review !== "approved") return "in_review";
      return "running";
    case "paused":
      return "paused";
    case "ended":
      return "finished";
    case "failed":
      return review === "not_approved" ? "not_approved" : "stopped";
    case "cancelled":
      return "cancelled";
  }
}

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

/**
 * Who sees an advert (CTO ruling 29 Nov, ACA-1521 round 2): one of the server's two audiences, both
 * Meta's OWN targeting inside the circle around the venue, both from `META_AGE_MIN`:
 *
 *   guardians_nearby  parents within the area (Meta's own "Parents (All)" family status)
 *   adults_18_plus    every adult within the area
 *
 * There is no third choice and no age choice, and an audience is never made from the academy's
 * members: no member list, no custom or lookalike audience is ever uploaded to Meta. Spelled out
 * (not `typeof …[number]`): Encore's schema parser reads wire types.
 */
export type BoostAudience = "guardians_nearby" | "adults_18_plus";

export const BOOST_AUDIENCES: readonly BoostAudience[] = ["guardians_nearby", "adults_18_plus"];

export const isBoostAudience = (v: unknown): v is BoostAudience =>
  typeof v === "string" && BOOST_AUDIENCES.some((x) => x === v);

/** One audience the New boost flow may offer, as the server lists it (the console invents none). */
export interface BoostAudienceChoice {
  id: BoostAudience;
  /** The audience's youngest age: `META_AGE_MIN` for every audience. */
  ageMin: number;
}

/** The server's audiences for the New boost flow, in the order the flow shows them. */
export const boostAudienceChoices = (): BoostAudienceChoice[] =>
  BOOST_AUDIENCES.map((id) => ({ id, ageMin: META_AGE_MIN }));

/**
 * Meta's own "Parents (All)" family status: Meta decides who is a parent from its own signals;
 * Academorix sends no name, list or person to say who is one.
 */
export const META_PARENTS_FAMILY_STATUS: Readonly<{ id: string; name: string }> = Object.freeze({
  id: "6002714398372",
  name: "Parents (All)",
});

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
  /** What the advert promotes (the list's label). Absent on a boost made before the flow asked. */
  promote?: BoostPromote;
  /**
   * Who sees the advert: one of the server's two audiences (`BoostAudience`). Absent on a boost made
   * before the flow asked: it is picked before the boost is sent (`validateBoostMeta`).
   */
  audience?: BoostAudience;
  /**
   * The advert's picture: a picture of the academy's media (`img_…`, marketing `site_images`), or
   * null for an advert without one. Every athlete tagged in it must have photo consent that covers
   * advertising, checked by the server at send, at approval and every hour while it runs.
   */
  imageKey?: string | null;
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

/**
 * A total budget spread over the days a boost runs: the daily budget Meta takes, rounded DOWN so
 * the most it can spend never passes the total (integer minor units; 0 when the dates are unset).
 */
export function dailyFromTotal(totalMinor: number, startsAt: string, endsAt: string): number {
  const days = boostDays(startsAt, endsAt);
  if (days <= 0 || !Number.isSafeInteger(totalMinor) || totalMinor <= 0) return 0;
  return Math.floor(totalMinor / days);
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
  if (m.promote !== undefined && !isBoostPromote(m.promote))
    problems.push("Pick what the advert promotes");
  if (!isBoostAudience(m.audience)) problems.push("Pick who sees the advert");
  if (
    m.imageKey !== undefined &&
    m.imageKey !== null &&
    !(isSiteImageKey(m.imageKey) && m.imageKey.startsWith("img_"))
  )
    problems.push("Pick a picture from your academy's media");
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

/** Meta's targeting for a boost, exactly as the ad set is made with it. */
export interface MetaTargeting {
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
  /** `guardians_nearby` only: Meta's own parents status (`META_PARENTS_FAMILY_STATUS`). */
  flexible_spec?: { family_statuses: { id: string; name: string }[] }[];
  /** Advantage+ audience off: Meta keeps to this targeting and never widens it. */
  targeting_automation: { advantage_audience: 0 };
}

/**
 * Meta's targeting for a boost: the circle around the venue, from 18, and for `guardians_nearby`
 * Meta's own parents status. No list, no interest, no custom or lookalike audience, nothing about a
 * member. The one place the targeting is built, so a test can prove an advert never reaches a
 * minor. A forged or unknown audience throws: nothing is sent to Meta.
 */
export function metaTargeting(area: BoostArea, audience: string): MetaTargeting {
  if (!isBoostAudience(audience)) throw new Error("Unknown boost audience");
  const circle: MetaTargeting = {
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
    targeting_automation: { advantage_audience: 0 },
  };
  switch (audience) {
    case "adults_18_plus":
      return circle;
    case "guardians_nearby":
      return {
        ...circle,
        flexible_spec: [{ family_statuses: [{ ...META_PARENTS_FAMILY_STATUS }] }],
      };
  }
}

const isPlainRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const onlyKeys = (r: Record<string, unknown>, allowed: readonly string[]): boolean =>
  Object.keys(r).every((k) => allowed.includes(k));

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/**
 * The last check before an ad set is made (meta-ads-graph.ts): true only for a targeting `metaTargeting`
 * could have built. One circle within the area limits, ages from `META_AGE_MIN` to `META_AGE_MAX`,
 * Advantage+ audience off, and at most Meta's own parents status; any other key (a custom,
 * lookalike or saved audience, an interest, a younger age, an exclusion) is a no.
 */
export function metaTargetingSafe(t: unknown): boolean {
  if (!isPlainRecord(t)) return false;
  const keys = ["geo_locations", "age_min", "age_max", "flexible_spec", "targeting_automation"];
  if (!onlyKeys(t, keys)) return false;
  const { age_min: min, age_max: max } = t;
  if (!isInt(min) || !isInt(max) || min < META_AGE_MIN || max > META_AGE_MAX || max < min)
    return false;
  const auto = t.targeting_automation;
  if (!isPlainRecord(auto) || !onlyKeys(auto, ["advantage_audience"])) return false;
  if (auto.advantage_audience !== 0) return false;
  const geo = t.geo_locations;
  if (!isPlainRecord(geo) || !onlyKeys(geo, ["custom_locations"])) return false;
  const places = geo.custom_locations;
  if (!Array.isArray(places) || places.length !== 1) return false;
  const [place] = places;
  if (!isPlainRecord(place)) return false;
  if (!onlyKeys(place, ["latitude", "longitude", "radius", "distance_unit"])) return false;
  const { latitude, longitude, radius } = place;
  if (place.distance_unit !== "kilometer") return false;
  if (typeof latitude !== "number" || typeof longitude !== "number" || !isInt(radius)) return false;
  if (radius < BOOST_LIMITS.radiusKmMin || radius > BOOST_LIMITS.radiusKmMax) return false;
  if (t.flexible_spec === undefined) return true;
  const spec = t.flexible_spec;
  if (!Array.isArray(spec) || spec.length !== 1) return false;
  const [only] = spec;
  if (!isPlainRecord(only) || !onlyKeys(only, ["family_statuses"])) return false;
  const statuses = only.family_statuses;
  return (
    Array.isArray(statuses) &&
    statuses.length === 1 &&
    statuses.every(
      (x) =>
        isPlainRecord(x) && onlyKeys(x, ["id", "name"]) && x.id === META_PARENTS_FAMILY_STATUS.id,
    )
  );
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

/** Who is in an advert's picture, as the media library declares it (never public). */
export interface BoostPictureDeclaration {
  people: SiteImagePeople;
  /** The athletes tagged (`ath_…`). */
  athletes: readonly string[];
}

/** The photo-consent check of an advert's picture: each tagged athlete, and whether all are covered. */
export interface BoostPictureCheck {
  /** True when the picture may go in an advert now. */
  ok: boolean;
  athletes: { id: string; covered: boolean }[];
}

/**
 * May this picture go in an advert now (pure)? Nobody or staff in it, or athletes who are all
 * tagged and whose photo consent all covers advertising (`covered`: people's photo answer, the
 * Consent Centre's Photo yes and its Marketing yes, the public rule of the academy's website).
 * An untagged picture of athletes, a missing declaration or one athlete not covered is a no.
 */
export function boostPictureCheck(
  d: BoostPictureDeclaration | null | undefined,
  covered: (athleteId: string) => boolean,
): BoostPictureCheck {
  if (!d) return { ok: false, athletes: [] };
  const athletes = [...new Set(d.athletes)].map((id) => ({ id, covered: covered(id) }));
  const ok = siteImageVisible({ people: d.people, athletes: [...d.athletes] }, (id) =>
    athletes.some((a) => a.id === id && a.covered),
  );
  return { ok, athletes };
}
