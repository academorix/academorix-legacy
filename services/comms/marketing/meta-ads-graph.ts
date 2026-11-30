import { createHmac } from "node:crypto";

import {
  metaAmountToMinor,
  metaReviewOf,
  metaTargeting,
  metaTargetingSafe,
  type BoostArea,
  type BoostAudience,
  type BoostMetaReview,
} from "@academorix/domain";

import {
  META_ADS_SCOPES,
  META_DIALOG_ORIGIN,
  META_GRAPH_ORIGIN,
  META_GRAPH_VERSION,
  metaAdsConfig,
  metaFetch,
} from "./meta-ads-config";
import { undoMetaMade, type MetaMade } from "./meta-ads-undo";

/*
 * The Meta Graph adapter of the ad-account connector and Boost (ACA-1521). The one file that talks
 * to Meta. Rules it keeps:
 *
 *   - the app secret, the code and every token travel in a POST body or the Authorization header,
 *     never in a URL; each call carries `appsecret_proof` (HMAC-SHA256 of the token with the app
 *     secret), so a token copied out of Academorix is useless without the secret;
 *   - parsers keep only what the connector stores (ids, business names, currency, status, the
 *     chosen page's Instagram @username) and drop everything else Meta sends (a page access token,
 *     an owner, an Instagram account's id, any person);
 *   - errors carry Graph's code and type only, never a response body or a token; code 190 means the
 *     token is gone (`MetaTokenInvalid`: the caller flags the connection to reconnect);
 *   - an advert's targeting is Meta's own (domain `metaTargeting`: the circle around the venue, from
 *     18, parents or adults), checked once more (`metaTargetingSafe`) before anything is made; no
 *     call here uploads a member list or makes a custom, lookalike or saved audience, and none may
 *     be added (boost.test.ts and meta-ads-audience.test.ts check every Graph call and this file);
 *   - nothing here logs.
 */

export class MetaGraphError extends Error {
  constructor(
    readonly code: number,
    readonly httpStatus: number,
  ) {
    super(`Meta answered error ${code} (HTTP ${httpStatus})`);
    this.name = "MetaGraphError";
  }
}

/** Meta no longer accepts the token (revoked, expired, password changed): reconnect. */
export class MetaTokenInvalid extends MetaGraphError {
  constructor(httpStatus: number) {
    super(190, httpStatus);
    this.name = "MetaTokenInvalid";
  }
}

export interface MetaToken {
  accessToken: string;
  /** Epoch ms. */
  expiresAt: number;
}

export interface MetaAdAccount {
  id: string;
  name: string;
  currency: string;
  /** Meta's account_status 1 = active; anything else can't run adverts. */
  active: boolean;
}

export interface MetaPage {
  id: string;
  name: string;
}

const graph = (path: string) => `${META_GRAPH_ORIGIN}/${META_GRAPH_VERSION}${path}`;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function proofFor(token: string): string {
  return createHmac("sha256", metaAdsConfig().appSecret()).update(token).digest("hex");
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function errorOf(status: number, body: unknown): MetaGraphError {
  const e = isRecord(body) && isRecord(body.error) ? body.error : null;
  const code = e && typeof e.code === "number" ? e.code : 0;
  return code === 190 ? new MetaTokenInvalid(status) : new MetaGraphError(code, status);
}

/** One Graph call with the member's token. Parameters go in the query (GET) or the body (POST). */
async function call(
  method: "GET" | "POST" | "DELETE",
  path: string,
  token: string,
  params: Record<string, string> = {},
): Promise<unknown> {
  const all = { ...params, appsecret_proof: proofFor(token) };
  const url = new URL(graph(path));
  let body: string | undefined;
  if (method === "POST") body = new URLSearchParams(all).toString();
  else for (const [k, v] of Object.entries(all)) url.searchParams.set(k, v);
  const res = await metaFetch(url.toString(), {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    ...(body ? { body } : {}),
  });
  const parsed = await readJson(res);
  if (!res.ok || (isRecord(parsed) && isRecord(parsed.error))) throw errorOf(res.status, parsed);
  return parsed;
}

/** Meta's consent screen for this academy's connect (state and PKCE challenge from the caller). */
export function metaAuthorizeUrl(state: string, challenge: string): string {
  const cfg = metaAdsConfig();
  const u = new URL(`${META_DIALOG_ORIGIN}/${META_GRAPH_VERSION}/dialog/oauth`);
  u.searchParams.set("client_id", cfg.appId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", META_ADS_SCOPES.join(","));
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

async function tokenCall(params: Record<string, string>): Promise<MetaToken> {
  const res = await metaFetch(graph("/oauth/access_token"), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const body = await readJson(res);
  if (!res.ok || !isRecord(body)) throw errorOf(res.status, body);
  const accessToken = str(body.access_token);
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 0;
  if (!accessToken) throw new MetaGraphError(0, res.status);
  // No expiry from Meta = a long-lived token without one; check it again in 60 days.
  const ttl = expiresIn > 0 ? expiresIn : 60 * 86_400;
  return { accessToken, expiresAt: Date.now() + ttl * 1000 };
}

/**
 * The callback's code → a short-lived token (server side, with the app secret and the PKCE
 * verifier) → a long-lived token (about 60 days). Only the long-lived one is kept.
 */
export async function exchangeMetaCode(code: string, verifier: string): Promise<MetaToken> {
  const cfg = metaAdsConfig();
  const short = await tokenCall({
    client_id: cfg.appId,
    client_secret: cfg.appSecret(),
    redirect_uri: cfg.redirectUri,
    code,
    code_verifier: verifier,
  });
  return tokenCall({
    grant_type: "fb_exchange_token",
    client_id: cfg.appId,
    client_secret: cfg.appSecret(),
    fb_exchange_token: short.accessToken,
  });
}

const dataOf = (body: unknown): unknown[] =>
  isRecord(body) && Array.isArray(body.data) ? body.data : [];

/** The ad accounts the member may use: id, business name, currency, active. Nothing else kept. */
export async function listMetaAdAccounts(token: string): Promise<MetaAdAccount[]> {
  const body = await call("GET", "/me/adaccounts", token, {
    fields: "id,name,currency,account_status",
    limit: "50",
  });
  const out: MetaAdAccount[] = [];
  for (const row of dataOf(body)) {
    if (!isRecord(row)) continue;
    const id = str(row.id);
    const currency = str(row.currency);
    if (!id || !/^act_\d{1,30}$/.test(id) || !currency || !/^[A-Z]{3}$/.test(currency)) continue;
    out.push({
      id,
      name: (str(row.name) ?? "Ad account").slice(0, 120),
      currency,
      active: row.account_status === 1,
    });
  }
  return out;
}

/** The Facebook pages the member may run adverts for: id and name only (no page token is kept). */
export async function listMetaPages(token: string): Promise<MetaPage[]> {
  const body = await call("GET", "/me/accounts", token, { fields: "id,name", limit: "50" });
  const out: MetaPage[] = [];
  for (const row of dataOf(body)) {
    if (!isRecord(row)) continue;
    const id = str(row.id);
    if (!id || !/^\d{1,30}$/.test(id)) continue;
    out.push({ id, name: (str(row.name) ?? "Page").slice(0, 120) });
  }
  return out;
}

/** An Instagram @username: letters, digits, "." and "_", at most 30 (Instagram's own rule). */
export const INSTAGRAM_NAME = /^[A-Za-z0-9._]{1,30}$/;

/**
 * The Instagram account Meta links to a Facebook page, by its name only (the @username), for the Meta
 * card. Asks for `instagram_business_account{username}` and keeps nothing else: not the account's id,
 * not any other field Meta sends. Best effort and never throws: null when the page has no Instagram
 * account, Meta does not share it under the connector's permissions, the answer is not a username, or
 * the call fails (connecting and choosing never wait on it).
 */
export async function metaPageInstagramName(token: string, pageId: string): Promise<string | null> {
  if (!/^\d{1,30}$/.test(pageId)) return null;
  try {
    const body = await call("GET", `/${pageId}`, token, {
      fields: "instagram_business_account{username}",
    });
    const account =
      isRecord(body) && isRecord(body.instagram_business_account)
        ? body.instagram_business_account
        : null;
    const name = account ? str(account.username) : null;
    return name && INSTAGRAM_NAME.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** Remove the academy's grant from Meta (disconnect). Best effort: the token is purged anyway. */
export async function revokeMetaGrant(token: string): Promise<void> {
  await call("DELETE", "/me/permissions", token);
}

const idOf = (body: unknown): string => {
  const id = isRecord(body) ? str(body.id) : null;
  if (!id) throw new MetaGraphError(0, 200);
  return id;
};

export interface MetaBoostSpec {
  name: string;
  headline: string;
  primaryText: string;
  link: string;
  area: BoostArea;
  /** Who sees the advert: one of the server's two audiences, Meta's own targeting in the area. */
  audience: BoostAudience;
  dailyBudgetMinor: number;
  startsAt: string;
  endsAt: string;
  /**
   * A short-lived signed link to the picture's EXIF-free copy, or null for an advert without one.
   * Meta copies the picture when it makes the creative; the link expires minutes later.
   */
  pictureUrl: string | null;
}

export interface MetaBoostIds {
  campaignId: string;
  adSetId: string;
  creativeId: string;
  adId: string;
}

/** The launch was stopped (a disconnect, a switch going off) before its advert was switched on. */
export class MetaLaunchStopped extends Error {
  constructor() {
    super("the launch was stopped before the advert was switched on");
    this.name = "MetaLaunchStopped";
  }
}

/** The targeting failed the last check (`metaTargetingSafe`): nothing was made on Meta. */
export class MetaTargetingRefused extends Error {
  constructor() {
    super("the advert's targeting failed the last check before Meta");
    this.name = "MetaTargetingRefused";
  }
}

/**
 * Switch the built campaign on only while the launch still stands: the caller runs `switchOn` (or
 * not) and answers whether it did.
 */
export type MetaGoLive = (switchOn: () => Promise<void>) => Promise<boolean>;

const alwaysGoLive: MetaGoLive = async (switchOn) => {
  await switchOn();
  return true;
};

/**
 * Make the advert in the academy's ad account: a campaign (paused while it is built), an ad set
 * with the budget, the dates and the audience's targeting (`metaTargeting`: Meta's own, inside the
 * circle, from 18; checked by `metaTargetingSafe` before anything is made), the creative for the
 * academy's page, the ad; then switch the campaign on through `goLive`, which refuses when the
 * launch was stopped meanwhile (`MetaLaunchStopped`). `onCampaignMade` stores the campaign id at
 * once, so a launch interrupted half way can still be stopped. Any step failing, or a stopped
 * launch, deletes everything made, newest first (ad, creative, ad set, campaign; best effort,
 * `undoMetaMade`), and rethrows, so nothing half-made spends or stays behind.
 */
export async function createMetaBoost(
  token: string,
  accountId: string,
  pageId: string,
  spec: MetaBoostSpec,
  onCampaignMade: (campaignId: string) => Promise<void> = async () => undefined,
  goLive: MetaGoLive = alwaysGoLive,
): Promise<MetaBoostIds> {
  // Built and checked before Meta is asked anything: an unknown audience throws in `metaTargeting`,
  // and a targeting that could reach a minor or carry an audience list never leaves.
  const targeting = metaTargeting(spec.area, spec.audience);
  if (!metaTargetingSafe(targeting)) throw new MetaTargetingRefused();
  const campaignId = idOf(
    await call("POST", `/${accountId}/campaigns`, token, {
      name: spec.name,
      objective: "OUTCOME_TRAFFIC",
      status: "PAUSED",
      special_ad_categories: "[]",
      is_adset_budget_sharing_enabled: "false",
    }),
  );
  const made: MetaMade[] = [{ kind: "campaign", id: campaignId }];
  try {
    await onCampaignMade(campaignId);
    const adSetId = idOf(
      await call("POST", `/${accountId}/adsets`, token, {
        name: spec.name,
        campaign_id: campaignId,
        daily_budget: String(spec.dailyBudgetMinor),
        billing_event: "IMPRESSIONS",
        optimization_goal: "LINK_CLICKS",
        bid_strategy: "LOWEST_COST_WITHOUT_CAP",
        start_time: spec.startsAt,
        end_time: spec.endsAt,
        targeting: JSON.stringify(targeting),
        status: "ACTIVE",
      }),
    );
    made.push({ kind: "adset", id: adSetId });
    const creativeId = idOf(
      await call("POST", `/${accountId}/adcreatives`, token, {
        name: spec.name,
        object_story_spec: JSON.stringify({
          page_id: pageId,
          link_data: {
            link: spec.link,
            message: spec.primaryText,
            name: spec.headline,
            ...(spec.pictureUrl ? { picture: spec.pictureUrl } : {}),
            call_to_action: { type: "LEARN_MORE", value: { link: spec.link } },
          },
        }),
      }),
    );
    made.push({ kind: "adcreative", id: creativeId });
    const adId = idOf(
      await call("POST", `/${accountId}/ads`, token, {
        name: spec.name,
        adset_id: adSetId,
        creative: JSON.stringify({ creative_id: creativeId }),
        status: "ACTIVE",
      }),
    );
    made.push({ kind: "ad", id: adId });
    const live = await goLive(async () => {
      await call("POST", `/${campaignId}`, token, { status: "ACTIVE" });
    });
    if (!live) throw new MetaLaunchStopped();
    return { campaignId, adSetId, creativeId, adId };
  } catch (e) {
    await undoMetaMade(made, (id) => call("DELETE", `/${id}`, token));
    throw e;
  }
}

/** Switch the boost's campaign on, pause it, or archive it (an ended boost). */
export async function setMetaCampaignStatus(
  token: string,
  campaignId: string,
  status: "ACTIVE" | "PAUSED" | "ARCHIVED",
): Promise<void> {
  await call("POST", `/${campaignId}`, token, { status });
}

export interface MetaResults {
  spendMinor: number;
  impressions: number;
  clicks: number;
  /** The people Meta says saw the advert. */
  reach: number;
  /** The leads Meta reports for the advert (its `lead` action); null while Meta reports none. */
  signUps: number | null;
}

const count = (v: unknown): number => {
  const s = typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  return /^\d{1,15}$/.test(s) ? Number(s) : 0;
};

/** The `lead` count of Meta's `actions` list, or null when the list has no such row. */
function leadsOf(actions: unknown): number | null {
  if (!Array.isArray(actions)) return null;
  const row = actions.find((x) => isRecord(x) && x.action_type === "lead");
  return isRecord(row) ? count(row.value) : null;
}

/**
 * Spend (integer minor units of the account's currency), impressions, clicks, reach and the leads
 * Meta reports so far: exactly Meta's figures, nothing worked out here.
 */
export async function metaCampaignResults(
  token: string,
  campaignId: string,
  currency: string,
): Promise<MetaResults> {
  const body = await call("GET", `/${campaignId}/insights`, token, {
    fields: "spend,impressions,clicks,reach,actions",
    date_preset: "maximum",
  });
  const row = dataOf(body).find(isRecord);
  if (!row) return { spendMinor: 0, impressions: 0, clicks: 0, reach: 0, signUps: null };
  const spend = typeof row.spend === "string" ? metaAmountToMinor(row.spend, currency) : null;
  return {
    spendMinor: spend ?? 0,
    impressions: count(row.impressions),
    clicks: count(row.clicks),
    reach: count(row.reach),
    signUps: leadsOf(row.actions),
  };
}

/** Meta's review of one ad, from its effective status (null: a word that says nothing about it). */
export async function metaAdReview(token: string, adId: string): Promise<BoostMetaReview | null> {
  const body = await call("GET", `/${adId}`, token, { fields: "effective_status" });
  const status = isRecord(body) ? str(body.effective_status) : null;
  return status ? metaReviewOf(status) : null;
}
