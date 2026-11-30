import type {
  BoostApproval,
  BoostAudienceChoice,
  BoostDetail,
  BoostInput,
  BoostPicture,
  BoostSummary,
  MetaAdsStatus,
  MetaAdsView,
} from "@academorix/api";
import {
  BOOST_LIMITS,
  BOOST_PROMOTES,
  META_AGE_MIN,
  boostBudgetBounds,
  boostDays,
  canTransitionBoost,
  dailyFromTotal,
  isBoostAudience,
  isBoostPromote,
  type BoostAudience,
  type BoostShownStatus,
  type BoostState,
} from "@academorix/domain";

/*
 * Marketing → Ads (ACA-1521, boards BoostConnect, BoostFlowP1, BoostFlowP2): the pure rules the
 * Boosts and Channels tabs and the New boost drawer draw from. No React, no fetch: the screens
 * read the server's answers (`available`, `canManage`, `canApprove`, `approveNeedsStepUp`,
 * `boostApproval`, a picture's `ok`) and only decide how to show them. The server enforces every
 * rule again.
 */

// --- tabs and channels ---------------------------------------------------------------------------

export type AdsTab = "boosts" | "channels";
export const ADS_TABS: readonly AdsTab[] = ["boosts", "channels"];

/**
 * The channels the Channels tab lists (CTO 29 Nov): Meta (Facebook and Instagram) today, Google Ads
 * and TikTok as Coming. No other channel is listed. A Coming entry exists only while the Linear issue
 * that builds it is open (`issue`); the public landing page names Meta only.
 */
export type AdChannelId = "meta" | "google_ads" | "tiktok";
export interface AdChannel {
  id: AdChannelId;
  state: "live" | "coming";
  /** The Linear issue that builds a Coming channel. */
  issue?: string;
}
export const AD_CHANNELS: readonly AdChannel[] = [
  { id: "meta", state: "live" },
  { id: "google_ads", state: "coming", issue: "ACA-2845" },
  { id: "tiktok", state: "coming", issue: "ACA-2846" },
];

/** The channels drawn as Coming under "Other channels". */
export const comingChannels = (): readonly AdChannel[] =>
  AD_CHANNELS.filter((c) => c.state === "coming");

// --- the Meta card -------------------------------------------------------------------------------

/**
 * The Meta card's state (board BoostConnect, states 1 to 4): from the server's answers, plus
 * `waiting` while the member signs in on Meta's page in another tab.
 */
export type MetaCardState =
  | "off"
  | "needs_app"
  | "not_connected"
  | "connecting"
  | "choose"
  | "connected"
  | "expired";

export function metaCardState(
  m: Pick<MetaAdsView, "available" | "configured" | "hasApp" | "status">,
  waiting: boolean,
): MetaCardState {
  if (!m.available || !m.configured) return "off";
  if (!m.hasApp) return "needs_app";
  const byStatus: Readonly<Record<MetaAdsStatus, MetaCardState>> = {
    connected: "connected",
    pending: "choose",
    needs_reconnect: waiting ? "connecting" : "expired",
    never: waiting ? "connecting" : "not_connected",
    disconnected: waiting ? "connecting" : "not_connected",
  };
  return byStatus[m.status];
}

/** A boost can be made only while Boost is on and an ad account is chosen. */
export const mayStartBoost = (
  m: Pick<MetaAdsView, "available" | "configured" | "hasApp" | "status" | "boostAvailable">,
): boolean => metaCardState(m, false) === "connected" && m.boostAvailable;

/**
 * Why New boost can't be pressed yet (round 2, D4): the Meta card's state, or Boost not switched on
 * for the academy. `marketing.ads.newBlocked.<word>` says what to do in Channels.
 */
export type NewBoostBlock =
  | "off"
  | "needs_app"
  | "not_connected"
  | "choose"
  | "expired"
  | "boost_off";

/**
 * The page's New boost button (round 2, D4; ui.md "not now"): hidden only from a member the server says
 * can't manage marketing or boosts (persona is presentation); for one who can, it shows, ready or
 * disabled with the reason, never hidden because Meta isn't connected yet.
 */
export type NewBoostAction =
  | { kind: "hidden" }
  | { kind: "ready" }
  | { kind: "blocked"; reason: NewBoostBlock };

export function newBoostAction(
  m: MetaAdsView | null | undefined,
  canManageBoosts: boolean,
): NewBoostAction {
  if (!m || !m.canManage || !canManageBoosts) return { kind: "hidden" };
  const state = metaCardState(m, false);
  if (state === "connected")
    return m.boostAvailable ? { kind: "ready" } : { kind: "blocked", reason: "boost_off" };
  // Without `waiting` the card is never "connecting"; were it, the member still has to connect.
  return { kind: "blocked", reason: state === "connecting" ? "not_connected" : state };
}

/** An Instagram @username: letters, digits, "." and "_", at most 30 (the server keeps only these). */
const INSTAGRAM_NAME = /^[A-Za-z0-9._]{1,30}$/;

/**
 * The connected card's Instagram line (round 2, D5): the server's name-only field as "@name", or null
 * while Meta shares none for the page (the card then says so). Nothing else about the account exists
 * on the wire.
 */
export function instagramHandle(m: Pick<MetaAdsView, "instagram">): string | null {
  const name = m.instagram?.name ?? "";
  return INSTAGRAM_NAME.test(name) ? `@${name}` : null;
}

/** Where Meta's sign-in sends the browser back (`?metaAds=<word>`, `metaAdsReturnUrl` on the server). */
export type MetaReturnWord = "connected" | "failed" | "cancelled" | "unavailable" | "in_use";
const RETURN_WORDS: readonly MetaReturnWord[] = [
  "connected",
  "failed",
  "cancelled",
  "unavailable",
  "in_use",
];

/** The `?metaAds=` word of a query string, or null for none or an unknown one. */
export function metaReturnWord(search: string): MetaReturnWord | null {
  const value = new URLSearchParams(search).get("metaAds");
  return RETURN_WORDS.find((w) => w === value) ?? null;
}

/** How each return is announced: never colour alone (the notice carries its icon and words). */
export const META_RETURN_KIND: Readonly<
  Record<MetaReturnWord, "success" | "info" | "warning" | "danger">
> = {
  connected: "success",
  failed: "danger",
  cancelled: "info",
  unavailable: "warning",
  in_use: "warning",
};

/**
 * The server returns to Marketing settings; the Meta card lives under Ads → Channels. The address
 * that carries the word there, or null when the query has no word to carry.
 */
export function channelsHrefFor(search: string): string | null {
  const word = metaReturnWord(search);
  return word ? `/marketing/ads?tab=channels&metaAds=${word}` : null;
}

/** The server's refusal codes the Meta card words itself (the rest show the server's message). */
export function metaRefusalWord(code: string | null | undefined): "in_use" | "reconnect" | null {
  if (code === "marketing_meta_ads_account_in_use") return "in_use";
  if (code === "marketing_meta_ads_reconnect") return "reconnect";
  return null;
}

// --- status words and actions --------------------------------------------------------------------

export type StatusTone = "default" | "accent" | "success" | "warning" | "danger";
export type StatusIcon =
  | "pencil"
  | "clock"
  | "send"
  | "eye"
  | "play"
  | "pause"
  | "check"
  | "xmark"
  | "stop"
  | "ban";

/**
 * Every shown status as a chip: a word (`marketing.ads.status.<status>`), an icon and a tone, so a
 * status is never colour alone.
 */
export const BOOST_STATUS_LOOK: Readonly<
  Record<BoostShownStatus, { tone: StatusTone; icon: StatusIcon }>
> = {
  draft: { tone: "default", icon: "pencil" },
  waiting_approval: { tone: "warning", icon: "clock" },
  sending: { tone: "accent", icon: "send" },
  in_review: { tone: "accent", icon: "eye" },
  running: { tone: "success", icon: "play" },
  paused: { tone: "warning", icon: "pause" },
  finished: { tone: "default", icon: "check" },
  not_approved: { tone: "danger", icon: "xmark" },
  stopped: { tone: "danger", icon: "stop" },
  cancelled: { tone: "default", icon: "ban" },
};

/** What a member may press on a boost row (`canManage` is the server's answer for the list). */
export interface BoostRowActions {
  pause: boolean;
  resume: boolean;
  end: boolean;
  submit: boolean;
  cancel: boolean;
}

export function boostRowActions(state: BoostState, canManage: boolean): BoostRowActions {
  return {
    pause: canManage && state === "active" && canTransitionBoost(state, "paused"),
    resume: canManage && state === "paused" && canTransitionBoost(state, "active"),
    end: canManage && canTransitionBoost(state, "ended"),
    submit: canManage && canTransitionBoost(state, "submitted"),
    cancel: canManage && canTransitionBoost(state, "cancelled"),
  };
}

/** Approve or send back: only on a boost waiting for approval, and only when the server says so. */
export const mayDecide = (state: BoostState, canApprove: boolean): boolean =>
  canApprove && state === "submitted";

// --- approval (round 2) -----------------------------------------------------------------------------

/**
 * How the approval is worded (board BoostFlowP2 "You submit it, so you approve it"; CTO ruling 29 Nov):
 *   self             this member approves what they send, after confirming it's them (a step-up)
 *   second_approver  the academy requires a second approver: another member approves
 *   approver         a member who can approve boosts approves it (this one can't)
 * Always from the server's answers (`boostApproval`, `canApprove`, `approveNeedsStepUp`,
 * `secondApproverRequired`); nothing here decides who may approve.
 */
export type ApprovalWording = "self" | "second_approver" | "approver";

/** The New boost drawer's last step, from the server's `boostApproval` for this member. */
export function approvalWording(a: BoostApproval): ApprovalWording {
  if (a.canSelfApprove) return "self";
  return a.secondApproverRequired ? "second_approver" : "approver";
}

/**
 * A boost's approval note for this member: null when it isn't waiting, or when they decide it with
 * no step-up first (the Approve button says enough).
 */
export function detailApprovalNote(
  b: Pick<BoostDetail, "state" | "canApprove" | "approveNeedsStepUp" | "secondApproverRequired">,
): ApprovalWording | null {
  if (b.state !== "submitted") return null;
  if (b.canApprove) return b.approveNeedsStepUp ? "self" : null;
  return b.secondApproverRequired ? "second_approver" : "approver";
}

// --- figures --------------------------------------------------------------------------------------

export interface BoostTotals {
  reach: number;
  clicks: number;
  signUps: number;
  /** One currency's spend, or null when the boosts were paid in more than one (never mixed). */
  spend: { currency: string; amountMinor: number } | null;
  /** Some boost has Meta's figures. */
  any: boolean;
}

/** The KPI row: Meta's figures added up as Meta reports them (integer minor units for money). */
export function boostTotals(items: readonly Pick<BoostSummary, "results">[]): BoostTotals {
  const withResults = items.flatMap((b) => (b.results ? [b.results] : []));
  const currencies = new Set(withResults.map((r) => r.currency));
  const currency = [...currencies][0];
  return {
    reach: withResults.reduce((n, r) => n + r.reach, 0),
    clicks: withResults.reduce((n, r) => n + r.clicks, 0),
    signUps: withResults.reduce((n, r) => n + (r.signUps ?? 0), 0),
    spend:
      currencies.size === 1 && currency
        ? { currency, amountMinor: withResults.reduce((n, r) => n + r.spendMinor, 0) }
        : null,
    any: withResults.length > 0,
  };
}

// --- the picture's consent gate --------------------------------------------------------------------

export interface PictureGate {
  /** The picture may go in the advert (the server's check now). */
  ok: boolean;
  /** The athletes whose photo consent doesn't cover advertising (names for the staff only). */
  blocked: readonly string[];
  gone: boolean;
}

/**
 * The picture step's gate (board BoostFlowP1 #2): no picture passes; a picture passes only when the
 * server's check says every tagged athlete's photo consent covers advertising. Continue stays shut
 * otherwise, and the step names whose consent doesn't cover it.
 */
export function pictureGate(picture: BoostPicture | null | undefined): PictureGate {
  if (!picture) return { ok: true, blocked: [], gone: false };
  const blocked = picture.athletes.filter((a) => !a.covered).map((a) => a.name);
  return { ok: picture.ok && !picture.gone, blocked, gone: picture.gone };
}

/**
 * Why the picture step's Continue is disabled (round 2, D3), or null when it may go on: the chosen
 * picture left the media (`gone`), a tagged athlete's photo consent doesn't cover advertising
 * (`not_covered`), or the server's check refused it for another reason (`refused`). No picture never
 * blocks. Worded by `marketing.ads.flow.continueBlocked.<word>`; the step's notice says the same.
 */
export type PictureBlock = "gone" | "not_covered" | "refused";

export function pictureBlock(
  imageKey: string,
  pictures: readonly BoostPicture[],
): PictureBlock | null {
  if (!imageKey) return null;
  const chosen = pictures.find((p) => p.key === imageKey);
  if (!chosen) return "gone";
  const gate = pictureGate(chosen);
  if (gate.ok) return null;
  if (gate.gone) return "gone";
  return gate.blocked.length > 0 ? "not_covered" : "refused";
}

// --- the audience ---------------------------------------------------------------------------------

/** The audience's age floor: fixed for every advert, never an option (domain `META_AGE_MIN`). */
export const AUDIENCE_AGE_FLOOR = META_AGE_MIN;

/**
 * The audience step's rows: who sees it (one of the server's audiences) and the area are chosen; the
 * under-18 row is locked and has no control.
 */
export interface AudienceRow {
  id: "who" | "area" | "under_18";
  locked: boolean;
}
export const AUDIENCE_ROWS: readonly AudienceRow[] = [
  { id: "who", locked: false },
  { id: "area", locked: false },
  { id: "under_18", locked: true },
];

/**
 * The audiences the step offers: exactly the server's list (`MetaAdsView.boostAudiences`, round 2),
 * in its order. The console adds none, renames none and drops one only when the server sent a value
 * this build does not know (it can't word it, so it can't offer it).
 */
export function audienceChoices(
  fromServer: readonly BoostAudienceChoice[] | null | undefined,
): readonly BoostAudienceChoice[] {
  return (fromServer ?? []).filter((c) => isBoostAudience(c.id));
}

/** The chosen audience when it is one of the server's choices, or null. */
export function chosenAudience(
  value: string,
  choices: readonly BoostAudienceChoice[],
): BoostAudience | null {
  const hit = choices.find((c) => c.id === value);
  return hit ? hit.id : null;
}

export const DEFAULT_RADIUS_KM = 8;

// --- the New boost flow ---------------------------------------------------------------------------

export type BoostFlowValues = {
  promote: string;
  name: string;
  headline: string;
  primaryText: string;
  link: string;
  /** A media picture key, or "" for an advert without one. */
  imageKey: string;
  /** Who sees the advert: one of the server's audiences, or "" until the member picks one. */
  audience: string;
  /** The venue (a branch scope id) the advert is shown around. */
  venue: string;
  radiusKm: number | null;
  /** The total budget in integer minor units of the ad account's currency. */
  totalMinor: number | null;
  /** `YYYY-MM-DD`, the academy's days. */
  startsOn: string;
  endsOn: string;
};

export const emptyBoostFlow = (link: string): BoostFlowValues => ({
  promote: "",
  name: "",
  headline: "",
  primaryText: "",
  link,
  imageKey: "",
  audience: "",
  venue: "",
  radiusKm: DEFAULT_RADIUS_KM,
  totalMinor: null,
  startsOn: "",
  endsOn: "",
});

export const PROMOTE_OPTIONS = BOOST_PROMOTES;

export type PromoteField = "promote" | "name" | "headline" | "primaryText" | "link";

/** An https address with a public host (the server checks it again). */
export function isAdvertLink(link: string): boolean {
  try {
    const url = new URL(link.trim());
    return (
      url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".")
    );
  } catch {
    return false;
  }
}

// --- the live preview beside the drawer -----------------------------------------------------------

/**
 * The preview's picture: none chosen, one that can't go in an advert (its consent check fails, or
 * it left the media: never drawn, so the preview never shows a child whose consent doesn't cover
 * advertising), or the chosen picture (`url` null while its thumbnail is being made).
 */
export type PreviewPicture =
  | { kind: "none" }
  | { kind: "blocked" }
  | { kind: "shown"; url: string | null };

export interface BoostPreviewModel {
  headline: string;
  text: string;
  /** The link's host ("elitesports.academorix.com"), or "" until it is an advert link. */
  host: string;
  picture: PreviewPicture;
}

/** What the live preview draws from the values as typed (boards BoostFlowP1, BoostFlowP2). */
export function boostPreview(
  v: Pick<BoostFlowValues, "headline" | "primaryText" | "link" | "imageKey">,
  pictures: readonly BoostPicture[],
): BoostPreviewModel {
  const chosen = v.imageKey ? (pictures.find((p) => p.key === v.imageKey) ?? null) : null;
  const picture: PreviewPicture = !v.imageKey
    ? { kind: "none" }
    : !chosen || !pictureGate(chosen).ok
      ? { kind: "blocked" }
      : { kind: "shown", url: chosen.url };
  return {
    headline: v.headline.trim(),
    text: v.primaryText.trim(),
    host: isAdvertLink(v.link) ? new URL(v.link.trim()).host : "",
    picture,
  };
}

/** Step 1's problems, by field. */
export function promoteProblems(v: BoostFlowValues): readonly PromoteField[] {
  const out: PromoteField[] = [];
  if (!isBoostPromote(v.promote)) out.push("promote");
  const name = v.name.trim();
  if (name.length < BOOST_LIMITS.nameMin || name.length > BOOST_LIMITS.nameMax) out.push("name");
  const headline = v.headline.trim();
  if (!headline || headline.length > BOOST_LIMITS.headlineMax) out.push("headline");
  const text = v.primaryText.trim();
  if (!text || text.length > BOOST_LIMITS.primaryTextMax) out.push("primaryText");
  if (!isAdvertLink(v.link) || v.link.length > BOOST_LIMITS.linkMax) out.push("link");
  return out;
}

export type AudienceProblem = "audience" | "venue" | "radius";

/** Step 3's problems: an audience the server offers, a venue with a place, and 1 to 80 km. */
export function audienceProblems(
  v: Pick<BoostFlowValues, "audience" | "venue" | "radiusKm">,
  venueHasPlace: (venue: string) => boolean,
  choices: readonly BoostAudienceChoice[],
): readonly AudienceProblem[] {
  const out: AudienceProblem[] = [];
  if (!chosenAudience(v.audience, choices)) out.push("audience");
  if (!v.venue || !venueHasPlace(v.venue)) out.push("venue");
  const r = v.radiusKm;
  if (
    r === null ||
    !Number.isFinite(r) ||
    r < BOOST_LIMITS.radiusKmMin ||
    r > BOOST_LIMITS.radiusKmMax
  )
    out.push("radius");
  return out;
}

export type BudgetProblem =
  | "dates"
  | "startPast"
  | "endBefore"
  | "tooLong"
  | "total"
  | "dailyLow"
  | "dailyHigh";

/** The days a boost runs, from the academy's first day to its last day (both counted). */
export function flowDays(startsOn: string, endsOn: string): number {
  const start = Date.parse(`${startsOn}T00:00:00Z`);
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

/**
 * Step 4's problems. `today` is the academy's day (`YYYY-MM-DD`); money is integer minor units of
 * the ad account's `currency`, spread over the days with the domain's own rule (rounded down).
 */
export function budgetProblems(
  v: Pick<BoostFlowValues, "startsOn" | "endsOn" | "totalMinor">,
  today: string,
  currency: string,
): readonly BudgetProblem[] {
  const out: BudgetProblem[] = [];
  const days = flowDays(v.startsOn, v.endsOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(v.endsOn))
    out.push("dates");
  else if (v.startsOn < today) out.push("startPast");
  else if (days === 0) out.push("endBefore");
  else if (days > BOOST_LIMITS.maxDays) out.push("tooLong");
  const total = v.totalMinor;
  if (total === null || !Number.isSafeInteger(total) || total <= 0) out.push("total");
  else if (days > 0) {
    const daily = Math.floor(total / days);
    const { min, max } = boostBudgetBounds(currency);
    if (daily < min) out.push("dailyLow");
    else if (daily > max) out.push("dailyHigh");
  }
  return out;
}

/** "About X a day for N days": the daily budget Meta takes for the total and the days. */
export function perDayOf(
  totalMinor: number | null,
  startsAt: string | null,
  endsAt: string | null,
): { dailyMinor: number; days: number } {
  if (totalMinor === null || !startsAt || !endsAt) return { dailyMinor: 0, days: 0 };
  return {
    dailyMinor: dailyFromTotal(totalMinor, startsAt, endsAt),
    days: boostDays(startsAt, endsAt),
  };
}

export interface BoostInputContext {
  idempotencyKey: string;
  /** The academy's wall time `YYYY-MM-DDTHH:mm` → an ISO instant (null when it can't be read). */
  toInstant: (wall: string) => string | null;
  /** The chosen venue's position. */
  place: { lat: number; lng: number } | null;
}

/**
 * The create input the drawer sends: what the advert promotes and says, its picture, who sees it
 * (one of the server's audiences), the area around the venue and the daily budget. There is no age
 * field: every audience starts at 18 on the server (`metaTargeting`), and nothing here can change it.
 */
export function toBoostInput(v: BoostFlowValues, ctx: BoostInputContext): BoostInput | null {
  const startsAt = ctx.toInstant(`${v.startsOn}T00:00`);
  const endsAt = ctx.toInstant(`${v.endsOn}T23:59`);
  if (!startsAt || !endsAt || !ctx.place || v.totalMinor === null || v.radiusKm === null)
    return null;
  if (!isBoostPromote(v.promote) || !isBoostAudience(v.audience)) return null;
  return {
    idempotencyKey: ctx.idempotencyKey,
    name: v.name.trim(),
    startsAt,
    endsAt,
    meta: {
      promote: v.promote,
      audience: v.audience,
      imageKey: v.imageKey ? v.imageKey : null,
      headline: v.headline.trim(),
      primaryText: v.primaryText.trim(),
      link: v.link.trim(),
      area: { latitude: ctx.place.lat, longitude: ctx.place.lng, radiusKm: v.radiusKm },
      dailyBudgetMinor: dailyFromTotal(v.totalMinor, startsAt, endsAt),
    },
  };
}
