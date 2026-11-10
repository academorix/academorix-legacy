/*
 * @academorix/analytics — product analytics without child PII.
 *
 *   "@academorix/analytics"         core: defineEvents / p, createAnalytics, the catalog registration,
 *                                   consent machine, redaction, replay rules, the debug adapter
 *   "@academorix/analytics/react"   AnalyticsProvider, useTrack, useTrackPage / useTrackScreen, useConsent
 *   "@academorix/analytics/web"     <Trackable>, <ConsentBanner>, PostHog web, GA4 (landing only)
 *   "@academorix/analytics/native"  <Trackable>, PostHog RN seam
 *
 * Keys are never here: each app reads its env NAME (VITE_POSTHOG_KEY, NEXT_PUBLIC_POSTHOG_KEY,
 * NEXT_PUBLIC_GA_ID, EXPO_PUBLIC_POSTHOG_KEY) and falls back to the debug adapter when unset.
 */
export {
  CatalogError,
  defineEvents,
  mergeCatalogs,
  p,
  PII_KEY_PATTERN,
  type Catalog,
  type EventProps,
  type EventSpec,
  type PropSpec,
} from "./core/catalog";
// `export *` so a product's `declare module` augmentation reaches the interface.
export * from "./core/register";
export {
  allows,
  consentReducer,
  createConsentStore,
  initialConsent,
  memoryConsentStorage,
  readStoredConsent,
  type ConsentCategory,
  type ConsentChoices,
  type ConsentEvent,
  type ConsentState,
  type ConsentStorage,
  type ConsentStore,
} from "./core/consent";
export {
  normalizePath,
  PERSON_ID_PREFIXES,
  REDACTED,
  sanitizeProps,
  scrubLabel,
} from "./core/redact";
export {
  scrubBreadcrumb,
  scrubErrorEvent,
  scrubMessage,
  scrubUrl,
  type ScrubbableBreadcrumb,
  type ScrubbableEvent,
} from "./core/error-scrub";
export { MASKED_REPLAY_CONFIG, REPLAY_BLOCKED_ROUTES, replayAllowedOn } from "./core/replay";
export {
  createAnalytics,
  type Analytics,
  type AnalyticsAdapter,
  type AnalyticsOptions,
  type TrackedEvent,
} from "./core/tracker";
export { debugAdapter, type DebugAdapter } from "./adapters/debug";
