/*
 * @academorix/analytics/web — React DOM: <Trackable>, the consent banner, localStorage consent,
 * the web provider adapters (PostHog web, GA4, the Meta / TikTok / LinkedIn ad tags) and
 * first-touch campaign attribution.
 */
export { Trackable, type TrackableProps } from "./trackable";
export {
  ConsentBanner,
  DEFAULT_CONSENT_COPY,
  type ConsentBannerCopy,
  type ConsentBannerProps,
} from "./consent-banner";
export { localStorageConsent } from "./storage";
export { posthogWebAdapter, type PostHogWebOptions } from "../adapters/posthog-web";
export { ga4Adapter, type Ga4Options } from "../adapters/ga4";
export {
  linkedinInsightAdapter,
  metaPixelAdapter,
  tiktokPixelAdapter,
} from "../adapters/ad-pixels";
export {
  bindAttributionConsent,
  CLICK_ID_KEYS,
  createAttributionStore,
  UTM_KEYS,
  type Attribution,
  type AttributionOptions,
  type AttributionStore,
  type UtmProps,
} from "./attribution";
export * from "../react";
