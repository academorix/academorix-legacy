/*
 * @academorix/analytics/web — React DOM: <Trackable>, the consent banner, localStorage consent,
 * the web provider adapters (PostHog web, with its two loaders: the pinned script the console
 * adds after consent and the bundled module the landing uses; GA4 for the landing; Meta Pixel and Google Ads for the
 * landing and the console sign-up; Snap, TikTok and LinkedIn for the landing), and the shared
 * sign-up ad attribution cookies.
 */
export { Trackable, type TrackableProps } from "./trackable";
export {
  ConsentBanner,
  DEFAULT_CONSENT_COPY,
  type ConsentBannerCopy,
  type ConsentBannerProps,
  type ConsentCopyField,
  type ConsentCopyMark,
} from "./consent-banner";
export { localStorageConsent } from "./storage";
export {
  POSTHOG_EU_HOST,
  posthogWebAdapter,
  type PostHogWebClient,
  type PostHogWebOptions,
} from "../adapters/posthog-web";
export { loadPostHogModule } from "../adapters/posthog-module";
export {
  posthogScriptLoader,
  type PostHogScript,
  type PostHogScriptOptions,
} from "./posthog-script";
export { ga4Adapter, type Ga4Options } from "../adapters/ga4";
export { metaPixelAdapter, type MetaPixelOptions } from "../adapters/meta-pixel";
export { googleAdsAdapter, type GoogleAdsOptions } from "../adapters/google-ads";
export { snapPixelAdapter, type SnapPixelOptions } from "../adapters/snap-pixel";
export { tiktokPixelAdapter, type TikTokPixelOptions } from "../adapters/tiktok-pixel";
export { linkedInInsightAdapter, type LinkedInInsightOptions } from "../adapters/linkedin-insight";
export {
  AD_CLICK_COOKIE,
  AD_CONSENT_COOKIE,
  AD_COOKIE_MAX_AGE,
  adCookies,
  gaClientIdFromCookie,
  gclidFromGclCookie,
  gclidFromSearch,
  parseCookies,
  readAdAttribution,
  type AdAttribution,
  type AdCookieOptions,
} from "./ad-attribution";
export * from "../react";
