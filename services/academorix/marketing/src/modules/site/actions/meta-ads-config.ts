import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";

import { envConfig } from "../../../../../../platform/service-kit/env-config";
import {
  assertFakesAllowed,
  fakeProviders,
} from "../../../../../../platform/service-kit/provider-mode";
import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import { createFakeMetaGraph, type FakeMetaGraph } from "./meta-ads-fake";

/*
 * The Meta ad-account connector's configuration (ACA-1521). Application secrets, names only; a
 * human sets each value per environment (`encore secret set --type <local|dev|prod> <Name>`),
 * never in a file, test or log:
 *
 *   MetaAdsAppSecret            the Meta app's secret (the app that asks for ads_management)
 *   MetaAdsTokenEncryptionKey   keyring `<kid>:<base64 32 bytes>[,…]`; the first key seals
 *
 * Config (not secret) lives in code in `../../../../../../platform/service-kit/env-config.ts`: the Meta app id (empty = the
 * connector is not configured here), the API origin for the callback
 * (`<apiBaseUrl>/integrations/meta-ads/callback`) and the console origin the member returns to
 * (`<consoleUrl>/marketing/settings`). Nothing here reads `process.env`.
 *
 * Tests need none: local and test use a development keyring and a placeholder app id, and every
 * Graph call goes through `setMetaAdsFetchForTests` (the fake in meta-ads-fake.ts records each call
 * and never reaches Meta). A preview environment answers from the same fake (row 14.25).
 */

const appSecret = secret("MetaAdsAppSecret");
const tokenKey = secret("MetaAdsTokenEncryptionKey");

/** The Graph API version every call names (one place to move it). */
export const META_GRAPH_VERSION = "v21.0";
export const META_GRAPH_ORIGIN = "https://graph.facebook.com";
export const META_DIALOG_ORIGIN = "https://www.facebook.com";

/**
 * What the connector asks Meta for: manage and read adverts in the academy's ad account, list the
 * ad accounts and pages the member may use, and run adverts for a page. No profile, no email.
 */
export const META_ADS_SCOPES = [
  "ads_management",
  "ads_read",
  "business_management",
  "pages_show_list",
  "pages_manage_ads",
] as const;

export function isLocal(): boolean {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
}

/** Where a sandbox app (placeholder secret, development keyring) is enough: local, test, previews. */
const sandboxAllowed = () => isLocal() || fakeProviders();

export interface MetaAdsConfig {
  /** "" = not configured here: connect answers `marketing_meta_ads_not_configured`. */
  appId: string;
  appSecret: () => string;
  redirectUri: string;
}

export function metaAdsConfig(): MetaAdsConfig {
  const cfg = envConfig();
  const base = cfg.apiBaseUrl;
  return {
    appId: cfg.metaAds.appId || (fakeProviders() ? "academorix-preview-meta-ads" : ""),
    appSecret: () => {
      const v = fakeProviders() ? undefined : readAppSecret(appSecret);
      if (v) return v;
      if (sandboxAllowed()) return "local-sandbox-not-a-secret";
      throw new Error("MetaAdsAppSecret is not set");
    },
    redirectUri: base ? `${base}/integrations/meta-ads/callback` : "",
  };
}

/** Where the browser lands after Meta's consent screen: the console's Marketing settings. */
export function metaAdsReturnUrl(): string {
  return `${envConfig().consoleUrl}/marketing/settings`;
}

let ring: Keyring | null = null;
export function metaAdsKeyring(): Keyring {
  ring ??= keyringFrom({
    value: readAppSecret(tokenKey),
    allowDevKey: sandboxAllowed(),
    name: "MetaAdsTokenEncryptionKey",
  });
  return ring;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
let fetchOverride: FetchLike | null = null;
let preview: FakeMetaGraph | null = null;

/** Tests only: route every Graph call to a fake (meta-ads-fake.ts). */
export function setMetaAdsFetchForTests(f: FetchLike | null): void {
  if (f) assertFakesAllowed("setMetaAdsFetchForTests");
  fetchOverride = f;
}

/** A Graph call that has not answered in this long is given up (the caller treats it as a failure). */
export const META_TIMEOUT_MS = 20_000;

/** Every Graph call. A preview environment answers from the fake, so connect and Boost work there. */
export const metaFetch: FetchLike = (input, init) => {
  if (fetchOverride) return fetchOverride(input, init);
  if (fakeProviders()) {
    preview ??= createFakeMetaGraph();
    return preview.fetch(input, init);
  }
  return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(META_TIMEOUT_MS) });
};
