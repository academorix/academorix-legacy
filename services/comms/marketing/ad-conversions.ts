import { secret } from "encore.dev/config";
import log from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { CacheKeyExists } from "encore.dev/storage/cache";

import { envConfig } from "../../lib/env-config";
import { readAppSecret } from "../../lib/secrets";
import { academySignedUp, type AcademySignedUpV1 } from "../../platform/tenancy/events";
import { adConversionClaims } from "./cache";

/*
 * Server-side ad conversions (row 20.16): Academorix's own sign-ups, relayed to Meta Conversions
 * API and GA4 Measurement Protocol, so a blocked or cookieless browser still counts.
 *
 *   - Consent first: an event without `advertising: true` builds no request (tenancy publishes
 *     only with that yes; this checks again).
 *   - Ids are hashed upstream: the email arrives as SHA-256 only; the event id is a hash of the
 *     tenant id. No name, phone, IP, tenant id or academy name goes to a provider.
 *   - Dedupe: Meta drops a server event whose `event_id` matches the pixel's `eventID`; GA4 has
 *     no such key, so every provider × event id is claimed once in the cache before sending
 *     (released on failure, so Pub/Sub's retry can send it).
 *   - Secrets by NAME, values set by a human: `MetaConversionsApiToken`,
 *     `Ga4MeasurementProtocolSecret`; ids in env-config `adConversions`. Missing = provider off.
 *     Logs carry the provider and HTTP status only — never a URL (GA4's secret is in its query).
 */

const metaToken = secret("MetaConversionsApiToken");
const ga4Secret = secret("Ga4MeasurementProtocolSecret");

const META_GRAPH_VERSION = "v23.0";
const SEND_TIMEOUT_MS = 10_000;

export type AdProvider = "meta" | "ga4";

export interface AdRequest {
  provider: AdProvider;
  url: string;
  body: Record<string, unknown>;
}

export interface AdConfig {
  metaPixelId: string;
  metaToken?: string;
  ga4MeasurementId: string;
  ga4Secret?: string;
}

/** The provider calls for one sign-up, or none without the Advertising yes (pure). */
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
  return out;
}

export interface SendDeps {
  fetch: typeof fetch;
  /** True when this provider × event id was not sent before (and is now claimed). */
  claim(provider: AdProvider, eventId: string): Promise<boolean>;
  release(provider: AdProvider, eventId: string): Promise<void>;
}

/** Send each request once; throws after releasing the claim so a retry can send it. */
export async function sendAdConversions(
  e: AcademySignedUpV1,
  config: AdConfig,
  deps: SendDeps,
): Promise<AdProvider[]> {
  const sent: AdProvider[] = [];
  for (const r of adConversionRequests(e, config)) {
    if (!(await deps.claim(r.provider, e.eventId))) continue;
    let res: Response;
    try {
      res = await deps.fetch(r.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(r.body),
        // A hung provider must not hold the subscription; a timeout is a failed send (retried).
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch {
      res = new Response(null, { status: 599 });
    }
    if (!res.ok) {
      await deps.release(r.provider, e.eventId);
      log.warn("ad conversion not accepted", { provider: r.provider, status: res.status });
      throw new Error(`${r.provider} conversion failed (${res.status})`);
    }
    sent.push(r.provider);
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
    await sendAdConversions(
      msg,
      { ...ids, metaToken: readAppSecret(metaToken), ga4Secret: readAppSecret(ga4Secret) },
      { fetch, ...cacheClaims },
    );
  },
});
