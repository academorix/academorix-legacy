/*
 * @academorix/analytics/web — React DOM: <Trackable>, the consent banner, localStorage consent,
 * and the web provider adapters (PostHog web; GA4, Meta Pixel and Google Ads — landing only).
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
export { metaPixelAdapter, type MetaPixelOptions } from "../adapters/meta-pixel";
export { googleAdsAdapter, type GoogleAdsOptions } from "../adapters/google-ads";
export * from "../react";
