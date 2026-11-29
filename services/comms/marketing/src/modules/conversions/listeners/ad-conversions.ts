import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { CacheKeyExists } from "encore.dev/storage/cache";

import { envConfig } from "../../../../../../lib/env-config";
import { readAppSecret } from "../../../../../../lib/secrets";
import {
  academySignedUp,
  type AcademySignedUpV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { adConversionClaims } from "../../../infra/cache";

/*
 * Server-side ad conversions (row 20.16): Academorix's own sign-ups, relayed to Meta Conversions
 * API, GA4 Measurement Protocol and Google Ads (an offline click conversion with
 * enhanced-conversion user data), so a blocked or cookieless browser still counts.
 *
 *   - Consent first: an event without `advertising: true` builds no request (tenancy publishes
 *     only with that yes; this checks again).
 *   - Ids are hashed upstream: the email arrives as SHA-256 only; the event id is a hash of the
 *     tenant id. No name, phone, IP, tenant id or academy name goes to a provider.
 *   - Dedupe: Meta drops a server event whose `event_id` matches the pixel's `eventID`; Google
 *     Ads does not count a second conversion with the same `orderId`; GA4 has no such key, so
 *     every provider × event id is claimed once in the cache before sending (released on
 *     failure, so Pub/Sub's retry can send it).
 *   - Google Ads credits a click: without a `gclid` nothing is sent there. The hashed email
 *     rides along as user data; ad personalisation stays DENIED.
 *   - Secrets by NAME, values set by a human: `MetaConversionsApiToken`,
 *     `Ga4MeasurementProtocolSecret`, `GoogleAdsDeveloperToken`, `GoogleAdsOAuthClientSecret`,
 *     `GoogleAdsRefreshToken`; ids in env-config `adConversions`. Missing = provider off.
 *     Logs carry the provider and HTTP status only — never a URL (GA4's secret is in its query),
 *     a header or a response body.
 */

const metaToken = secret("MetaConversionsApiToken");
const ga4Secret = secret("Ga4MeasurementProtocolSecret");
const googleAdsDeveloperToken = secret("GoogleAdsDeveloperToken");
const googleAdsClientSecret = secret("GoogleAdsOAuthClientSecret");
const googleAdsRefreshToken = secret("GoogleAdsRefreshToken");

const META_GRAPH_VERSION = "v23.0";
/** Google Ads REST API version. Google retires a version about a year after its release. */
const GOOGLE_ADS_API_VERSION = "v23";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_TIMEOUT_MS = 10_000;

export type AdProvider = "meta" | "ga4" | "google_ads";

export interface AdRequest {
  provider: AdProvider;
  url: string;
  /** Extra request headers (Google Ads carries its credentials here, never in the URL). */
  headers?: Record<string, string>;
  body: Record<string, unknown>;
}

export interface AdConfig {
  metaPixelId: string;
  metaToken?: string;
  ga4MeasurementId: string;
  ga4Secret?: string;
  /** The Google Ads account that owns the conversion action (dashes are ignored). */
  googleAdsCustomerId?: string;
  /** The sign-up conversion action's numeric id (an "import from clicks" action). */
  googleAdsConversionActionId?: string;
  /** The manager account the OAuth user works through; "" when it is the account itself. */
  googleAdsLoginCustomerId?: string;
  googleAdsDeveloperToken?: string;
  /** A short-lived OAuth access token (`googleAdsAccessToken`); never stored. */
  googleAdsAccessToken?: string;
}

const digits = (s: string | undefined) => (s ?? "").replace(/\D/g, "");

/** Is Google Ads set up, and does this sign-up carry a click to credit (pure)? */
export function googleAdsWanted(e: AcademySignedUpV1, c: AdConfig): boolean {
  return (
    e.advertising === true &&
    Boolean(e.gclid) &&
    Boolean(digits(c.googleAdsCustomerId)) &&
    Boolean(digits(c.googleAdsConversionActionId)) &&
    Boolean(c.googleAdsDeveloperToken)
  );
}

/** `yyyy-mm-dd hh:mm:ss+00:00`, the date shape the conversion upload accepts. */
function googleAdsDateTime(iso: string): string {
  return `${new Date(iso).toISOString().slice(0, 19).replace("T", " ")}+00:00`;
}

/** The Google Ads offline click conversion for one sign-up, or null (pure). */
export function googleAdsConversionRequest(e: AcademySignedUpV1, c: AdConfig): AdRequest | null {
  if (!googleAdsWanted(e, c) || !c.googleAdsAccessToken) return null;
  const customerId = digits(c.googleAdsCustomerId);
  const actionId = digits(c.googleAdsConversionActionId);
  const loginCustomerId = digits(c.googleAdsLoginCustomerId);
  return {
    provider: "google_ads",
    url: `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${customerId}:uploadClickConversions`,
    headers: {
      authorization: `Bearer ${c.googleAdsAccessToken}`,
      "developer-token": c.googleAdsDeveloperToken!,
      ...(loginCustomerId ? { "login-customer-id": loginCustomerId } : {}),
    },
    body: {
      conversions: [
        {
          gclid: e.gclid,
          conversionAction: `customers/${customerId}/conversionActions/${actionId}`,
          conversionDateTime: googleAdsDateTime(e.occurredAt),
          // Google's own dedupe key: a second upload with this id is not counted again.
          orderId: e.eventId,
          ...(e.emailSha256 ? { userIdentifiers: [{ hashedEmail: e.emailSha256 }] } : {}),
          consent: { adUserData: "GRANTED", adPersonalization: "DENIED" },
        },
      ],
      // Required by the API; a refused row comes back as `partialFailureError` on a 200.
      partialFailure: true,
      validateOnly: false,
    },
  };
}

export interface GoogleAdsOAuth {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

/** The refresh-token exchange for a Google Ads access token (pure; form-encoded body). */
export function googleAdsTokenRequest(o: GoogleAdsOAuth): { url: string; body: string } {
  return {
    url: GOOGLE_OAUTH_TOKEN_URL,
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: o.clientId,
      client_secret: o.clientSecret,
      refresh_token: o.refreshToken,
    }).toString(),
  };
}

/** A fresh access token; throws (status only) when Google refuses, so the delivery retries. */
export async function googleAdsAccessToken(f: typeof fetch, o: GoogleAdsOAuth): Promise<string> {
  const r = googleAdsTokenRequest(o);
  let res: Response;
  try {
    res = await f(r.url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: r.body,
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch {
    res = new Response(null, { status: 599 });
  }
  const json = res.ok ? ((await res.json().catch(() => null)) as { access_token?: unknown }) : null;
  if (typeof json?.access_token !== "string" || !json.access_token)
    throw new Error(`google_ads token exchange failed (${res.status})`);
  return json.access_token;
}

/**
 * Did Google Ads refuse the row on a 200 (pure)? A conversion it already holds is not a refusal:
 * that is the dedupe working.
 */
export function googleAdsRejected(responseBody: unknown): boolean {
  const failure = (responseBody as { partialFailureError?: unknown } | null)?.partialFailureError;
  if (!failure) return false;
  return !JSON.stringify(failure).includes("ALREADY_EXISTS");
}

/**
 * The provider calls for one sign-up, or none without the Advertising yes (pure). Google Ads is
 * included only with an access token in the config (`sendAdConversions` mints one when needed).
 */
export function adConversionRequests(e: AcademySignedUpV1, c: AdConfig): AdRequest[] {
  if (e.advertising !== true) return [];
  const out: AdRequest[] = [];
  if (c.metaPixelId && c.metaToken) {
    const userData: Record<string, unknown> = {};
    if (e.emailSha256) userData.em = [e.emailSha256];
    if (e.fbp) userData.fbp = e.fbp;
    if (e.fbc) userData.fbc = e.fbc;
    if (e.userAgent) userData.client_user_agent = e.userAgent;
    out.push({
      provider: "meta",
      url: `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(c.metaPixelId)}/events`,
      body: {
        data: [
          {
            event_name: "CompleteRegistration",
            event_time: Math.floor(Date.parse(e.occurredAt) / 1000),
            event_id: e.eventId,
            action_source: "website",
            user_data: userData,
          },
        ],
        // In the body, not the URL, so it never lands in an access log.
        access_token: c.metaToken,
      },
    });
  }
  // GA4 joins a server event to a visit only through the browser's client id.
  if (c.ga4MeasurementId && c.ga4Secret && e.gaClientId) {
    const q = new URLSearchParams({ measurement_id: c.ga4MeasurementId, api_secret: c.ga4Secret });
    out.push({
      provider: "ga4",
      url: `https://www.google-analytics.com/mp/collect?${q}`,
      body: {
        client_id: e.gaClientId,
        timestamp_micros: Date.parse(e.occurredAt) * 1000,
        consent: { ad_user_data: "GRANTED", ad_personalization: "DENIED" },
        ...(e.emailSha256 ? { user_data: { sha256_email_address: [e.emailSha256] } } : {}),
        events: [{ name: "sign_up", params: { method: "self_serve", engagement_time_msec: 1 } }],
      },
    });
  }
  const googleAds = googleAdsConversionRequest(e, c);
  if (googleAds) out.push(googleAds);
  return out;
}

export interface SendDeps {
  fetch: typeof fetch;
  /** True when this provider × event id was not sent before (and is now claimed). */
  claim(provider: AdProvider, eventId: string): Promise<boolean>;
  release(provider: AdProvider, eventId: string): Promise<void>;
  /** Mints a Google Ads access token; absent = Google Ads off. Called only after the claim. */
  googleAdsAccessToken?: () => Promise<string>;
}

async function post(deps: SendDeps, r: AdRequest): Promise<Response> {
  try {
    return await deps.fetch(r.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...r.headers },
      body: JSON.stringify(r.body),
      // A hung provider must not hold the subscription; a timeout is a failed send (retried).
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch {
    return new Response(null, { status: 599 });
  }
}

/** Send each request once; throws after releasing the claim so a retry can send it. */
export async function sendAdConversions(
  e: AcademySignedUpV1,
  config: AdConfig,
  deps: SendDeps,
): Promise<AdProvider[]> {
  const sent: AdProvider[] = [];
  const fail = async (provider: AdProvider, status: number): Promise<never> => {
    await deps.release(provider, e.eventId);
    warn("ad conversion not accepted", { provider, status });
    throw new Error(`${provider} conversion failed (${status})`);
  };

  // Meta and GA4 first: a Google sign-in problem must not hold them back.
  for (const r of adConversionRequests(e, { ...config, googleAdsAccessToken: undefined })) {
    if (!(await deps.claim(r.provider, e.eventId))) continue;
    const res = await post(deps, r);
    if (!res.ok) await fail(r.provider, res.status);
    sent.push(r.provider);
  }

  const presetToken = config.googleAdsAccessToken;
  const mint = presetToken ? () => Promise.resolve(presetToken) : deps.googleAdsAccessToken;
  if (mint && googleAdsWanted(e, config) && (await deps.claim("google_ads", e.eventId))) {
    const token = await mint().catch(() => null);
    const r = token
      ? googleAdsConversionRequest(e, { ...config, googleAdsAccessToken: token })
      : null;
    if (!r) return fail("google_ads", 401);
    const res = await post(deps, r);
    if (!res.ok) await fail("google_ads", res.status);
    // A refused row still answers 200 and the body says so. Only the verdict is read.
    if (googleAdsRejected(await res.json().catch(() => null))) await fail("google_ads", 422);
    sent.push("google_ads");
  }
  return sent;
}

const cacheClaims: Pick<SendDeps, "claim" | "release"> = {
  async claim(provider, eventId) {
    try {
      await adConversionClaims.setIfNotExists({ provider, eventId }, "1");
      return true;
    } catch (err) {
      if (err instanceof CacheKeyExists) return false;
      throw err;
    }
  },
  async release(provider, eventId) {
    await adConversionClaims.delete({ provider, eventId });
  },
};

export const _academySignedUp = new Subscription(academySignedUp, "marketing-ad-conversions", {
  handler: async (msg) => {
    const ids = envConfig().adConversions;
    const oauth: GoogleAdsOAuth = {
      clientId: ids.googleAdsOAuthClientId,
      clientSecret: readAppSecret(googleAdsClientSecret) ?? "",
      refreshToken: readAppSecret(googleAdsRefreshToken) ?? "",
    };
    const googleAdsSetUp = Boolean(oauth.clientId && oauth.clientSecret && oauth.refreshToken);
    await sendAdConversions(
      msg,
      {
        metaPixelId: ids.metaPixelId,
        ga4MeasurementId: ids.ga4MeasurementId,
        googleAdsCustomerId: ids.googleAdsCustomerId,
        googleAdsConversionActionId: ids.googleAdsConversionActionId,
        googleAdsLoginCustomerId: ids.googleAdsLoginCustomerId,
        metaToken: readAppSecret(metaToken),
        ga4Secret: readAppSecret(ga4Secret),
        googleAdsDeveloperToken: readAppSecret(googleAdsDeveloperToken),
      },
      {
        fetch,
        ...cacheClaims,
        ...(googleAdsSetUp
          ? { googleAdsAccessToken: () => googleAdsAccessToken(fetch, oauth) }
          : {}),
      },
    );
  },
});
