# @academorix/analytics

Product analytics for the console, the web landing and the mobile app, with no child personal data.
It holds a typed event catalog (`defineEvents`, with a property allowlist), `track()`, a consent state
machine (necessary / analytics / replay), the redaction that runs before anything leaves the device,
replay rules, `<Trackable>` for web and native, first-touch campaign attribution, and provider adapters:
PostHog (web and React Native), GA4 (landing and console), the Meta / TikTok / LinkedIn ad tags and a
console debug adapter. The package holds no keys. Each app reads its own
environment variable name and falls back to the debug adapter when it is unset.

## Public surface

| Entry                           | What it gives                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `@academorix/analytics`         | `defineEvents`, `p`, `mergeCatalogs`, `ACADEMORIX_EVENTS`, `createAnalytics`, consent store and reducer, `sanitizeProps`, `normalizePath`, `scrubLabel`, replay config, `debugAdapter` |
| `@academorix/analytics/react`   | `AnalyticsProvider`, `useTrack`, `useTrackPage` / `useTrackScreen`, `useConsent`                              |
| `@academorix/analytics/web`     | `<Trackable>`, `<ConsentBanner>`, PostHog web, GA4 (with cross-domain linker), `metaPixelAdapter`, `tiktokPixelAdapter`, `linkedinInsightAdapter`, `createAttributionStore` |
| `@academorix/analytics/native`  | `<Trackable>` and the PostHog React Native seam                                                                |

## Launch-campaign attribution

`signup_started`, `trial_started` and `trial_activated` tie a trial to the post or ad that produced it.
The landing stores the first visit's `utm_*` and ad click ids (`createAttributionStore`, functional
storage), adds them to every link into the console's `/sign-up`, and the console attaches the `utm_*`
codes to its sign-up events. Ad tags load only after analytics consent and receive `trial_started` as
their standard trial conversion. Conventions, env names and the GA4 / Google Ads steps:
`docs/runbooks/marketing-analytics.md`.

## Test

```bash
pnpm --filter @academorix/analytics test
```

The tests cover the catalog, redaction, the consent machine, attribution and the ad tags. Adapters are exercised through the
debug adapter, so the tests need no network.
